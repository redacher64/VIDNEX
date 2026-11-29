import React, { useEffect, useMemo, useState } from 'react';
import {
  BLOG_ARTICLES,
  BLOG_CATEGORY_KEYS,
  BLOG_HUB_LOCALES,
  type BlogCategoryKey,
  type BlogLocale,
  getBlogArticlePath,
  getBlogHomePath,
  getBlogUiLabels,
  isBlogHubLocale,
} from '../../data/blogArticles';
import type { PageKey, SupportedLocale } from '../../i18n/config';
import { BlogArticleView } from '../../components/BlogArticleView';
import { BlogIndexView } from '../../components/BlogIndexView';
import {
  CheckCircle2,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  ImageIcon,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from './AdminIcons';
import { BlogEditor } from './BlogEditor';
import type { AdminUserProfile } from './Login';
import {
  BLOG_ADMIN_PERMISSIONS,
  type AdminBlogArticleItem,
  type AdminBlogStatusFilter,
  type AdminBlogTranslationSummary,
  type BlogFullEditorFormState,
  type D1AdminArticleDetail,
  buildEditorStateFromSource,
  buildUnifiedAdminBlogArticles,
  canDeleteBlogArticle,
  canEditSpecificBlogArticle,
  canPublishBlogArticle,
  canWriteBlogArticle,
  computePerLocaleBlogStats,
  createEmptyBlogEditorState,
  filterAdminBlogArticles,
  hasBlogPermission,
} from './blogAdminLogic';

export {
  BLOG_ADMIN_PERMISSIONS,
  type AdminBlogArticleItem,
  type AdminBlogStatusFilter,
  type AdminBlogTranslationSummary,
  buildUnifiedAdminBlogArticles,
  filterAdminBlogArticles,
  hasBlogPermission,
};

interface BlogAdminProps {
  user: AdminUserProfile;
}

export const Blog: React.FC<BlogAdminProps> = ({ user }) => {
  const [d1Articles, setD1Articles] = useState<D1AdminArticleDetail[]>([]);
  const [loadingD1, setLoadingD1] = useState(true);
  const [syncingD1, setSyncingD1] = useState(false);
  const [busyArticleId, setBusyArticleId] = useState<string | null>(null);
  const [confirmTrashId, setConfirmTrashId] = useState<string | null>(null);
  const [loadingEditorId, setLoadingEditorId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [statusFilter, setStatusFilter] =
    useState<AdminBlogStatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Mode d'affichage : liste d'administration, éditeur D1 (création/modification) ou aperçu interactif
  const [viewMode, setViewMode] = useState<'list' | 'editor' | 'preview'>(
    'list'
  );
  const [editorInitialState, setEditorInitialState] =
    useState<BlogFullEditorFormState | null>(null);
  const [previewLocale, setPreviewLocale] = useState<BlogLocale>('fr');
  const [previewArticleSlug, setPreviewArticleSlug] = useState<string | null>(
    null
  );

  const uiFr = getBlogUiLabels('fr');

  const canWrite = hasBlogPermission(user, 'blog.write');
  const canEditAll = hasBlogPermission(user, 'blog.edit_all');
  const canDelete = canDeleteBlogArticle(user);
  const canPublish = canPublishBlogArticle(user);
  const canCreateDraft = canWriteBlogArticle(user);

  const loadD1BlogArticles = async () => {
    setLoadingD1(true);
    try {
      const res = await fetch('/api/admin/blog', {
        headers: { Accept: 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok && Array.isArray(data.articles)) {
        setD1Articles(data.articles);
      }
    } catch {
      // Conservation du catalogue statique si D1 est hors ligne
    } finally {
      setLoadingD1(false);
    }
  };

  useEffect(() => {
    loadD1BlogArticles();
  }, []);

  const handleImportExistingToD1 = async () => {
    if (!user.isOwner || syncingD1) return;
    setSyncingD1(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/blog', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ action: 'import_existing' }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setFeedback({
          type: 'success',
          message: `Synchronisation D1 terminée : ${data.importedArticles} article(s) et ${data.importedTranslations} traduction(s) importés (${data.skippedArticles} déjà présents).`,
        });
        await loadD1BlogArticles();
      } else {
        setFeedback({
          type: 'error',
          message:
            data.message || 'Impossible de synchroniser les articles avec D1.',
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        message: 'Erreur réseau lors de la synchronisation D1.',
      });
    } finally {
      setSyncingD1(false);
    }
  };

  const handleOpenEditArticle = async (
    articleId: string,
    locale: BlogLocale
  ) => {
    setLoadingEditorId(articleId);
    setFeedback(null);
    try {
      const staticArt =
        BLOG_ARTICLES.find((a) => a.id === articleId) || null;
      let d1Detail: D1AdminArticleDetail | null =
        d1Articles.find((a) => a.id === articleId) || null;

      if (d1Detail) {
        try {
          const res = await fetch(
            `/api/admin/blog?id=${encodeURIComponent(articleId)}`,
            { headers: { Accept: 'application/json' } }
          );
          const data = await res.json().catch(() => ({}));
          if (res.ok && data.ok && data.article) {
            d1Detail = data.article as D1AdminArticleDetail;
          }
        } catch {
          // Utilise le résumé D1 déjà chargé
        }
      }

      const initial = buildEditorStateFromSource({
        articleId,
        locale,
        staticArticle: staticArt,
        d1Article: d1Detail,
      });
      setEditorInitialState(initial);
      setPreviewArticleSlug(null);
      setViewMode('editor');
    } finally {
      setLoadingEditorId(null);
    }
  };

  const handleToggleArticleStatus = async (
    articleId: string,
    currentStatus: string
  ) => {
    if (!canPublish || busyArticleId) return;
    const nextAction = currentStatus === 'published' ? 'unpublish' : 'publish';
    setBusyArticleId(articleId);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/blog', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          action: nextAction,
          id: articleId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setFeedback({
          type: 'success',
          message: `Statut de l'article « ${articleId} » mis à jour : ${data.status === 'published' ? 'Publié' : 'Brouillon'}.`,
        });
        await loadD1BlogArticles();
      } else {
        setFeedback({
          type: 'error',
          message:
            data.message ||
            "Impossible de modifier le statut de l'article dans D1.",
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        message: 'Erreur réseau lors du changement de statut.',
      });
    } finally {
      setBusyArticleId(null);
    }
  };

  const handleTrashOrRestore = async (
    articleId: string,
    action: 'trash' | 'restore'
  ) => {
    if (!canDelete || busyArticleId) return;
    setBusyArticleId(articleId);
    setConfirmTrashId(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/blog', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ action, id: articleId }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setFeedback({
          type: 'success',
          message:
            action === 'trash'
              ? `Article « ${articleId} » mis à la corbeille (exclu du site public et des sitemaps).`
              : `Article « ${articleId} » restauré depuis la corbeille.`,
        });
        await loadD1BlogArticles();
      } else {
        setFeedback({
          type: 'error',
          message:
            data.message ||
            (action === 'trash'
              ? 'Impossible de mettre cet article à la corbeille.'
              : 'Impossible de restaurer cet article.'),
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        message: 'Erreur réseau lors de la mise à jour dans D1.',
      });
    } finally {
      setBusyArticleId(null);
    }
  };

  const allArticles = useMemo(
    () => buildUnifiedAdminBlogArticles(BLOG_ARTICLES, d1Articles),
    [d1Articles]
  );

  const filteredArticles = useMemo(
    () =>
      filterAdminBlogArticles(allArticles, {
        statusFilter,
        categoryFilter,
        searchQuery,
      }),
    [allArticles, statusFilter, categoryFilter, searchQuery]
  );

  const perLocaleStats = useMemo(
    () => computePerLocaleBlogStats(allArticles),
    [allArticles]
  );

  const stats = useMemo(() => {
    let activeTotal = 0;
    let publishedCount = 0;
    let draftCount = 0;
    let trashedCount = 0;
    let publishedTranslationsCount = 0;
    let draftTranslationsCount = 0;

    for (const art of allArticles) {
      if (art.status === 'trashed') {
        trashedCount++;
        continue;
      }
      activeTotal++;
      if (art.status === 'published') {
        publishedCount++;
      } else {
        draftCount++;
      }
      for (const tr of art.translations) {
        if (art.status === 'published' && tr.status === 'published') {
          publishedTranslationsCount++;
        } else if (tr.status !== 'trashed') {
          draftTranslationsCount++;
        }
      }
    }

    return {
      total: activeTotal,
      publishedCount,
      draftCount,
      trashedCount,
      publishedTranslationsCount,
      draftTranslationsCount,
    };
  }, [allArticles]);

  const handleOpenIndexPreview = (
    targetLocale: SupportedLocale = 'fr',
    targetSlug: string | null = null
  ) => {
    setPreviewLocale(isBlogHubLocale(targetLocale) ? targetLocale : 'en');
    setPreviewArticleSlug(targetSlug);
    setViewMode('preview');
  };

  const handlePreviewNavigatePath = (path: string) => {
    const clean = path.split('?')[0].split('#')[0].replace(/\/+$/, '');
    if (clean === '/blog') {
      setPreviewLocale('en');
      setPreviewArticleSlug(null);
      return;
    }
    const legacyEnMatch = clean.match(/^\/blog\/([^/]+)$/);
    if (legacyEnMatch) {
      setPreviewLocale('en');
      setPreviewArticleSlug(legacyEnMatch[1]);
      return;
    }
    const locHubMatch = clean.match(/^\/([a-z]{2})\/blog$/i);
    if (locHubMatch && isBlogHubLocale(locHubMatch[1].toLowerCase())) {
      setPreviewLocale(locHubMatch[1].toLowerCase() as BlogLocale);
      setPreviewArticleSlug(null);
      return;
    }
    const locArtMatch = clean.match(/^\/([a-z]{2})\/blog\/([^/]+)$/i);
    if (locArtMatch && isBlogHubLocale(locArtMatch[1].toLowerCase())) {
      setPreviewLocale(locArtMatch[1].toLowerCase() as BlogLocale);
      setPreviewArticleSlug(locArtMatch[2]);
    }
  };

  const handlePreviewNavigatePage = (pageKey: PageKey) => {
    if (pageKey === 'blog') {
      setPreviewArticleSlug(null);
    }
  };

  const activePermissionsLabels: string[] = [];
  if (user.isOwner) {
    activePermissionsLabels.push('Propriétaire (accès complet)');
  } else {
    if (canWrite) activePermissionsLabels.push('blog.write');
    if (canEditAll) activePermissionsLabels.push('blog.edit_all');
    if (canDelete) activePermissionsLabels.push('blog.delete');
    if (canPublish) activePermissionsLabels.push('blog.publish');
  }

  return (
    <div className="space-y-6" data-testid="admin-blog-panel">
      {/* En-tête et actions principales */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-admin-border pb-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-admin-text-muted">
            <FileText className="w-4 h-4 text-admin-text-muted" />
            <span>CMS Éditorial Multilingue (10 langues)</span>
            <span aria-hidden="true">·</span>
            <span>
              Droits actifs :{' '}
              <span className="font-mono">{activePermissionsLabels.join(' · ')}</span>
            </span>
          </div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-admin-text">
            Gestion du Blog (
            <span className="font-mono">{stats.publishedCount}</span> publiés ·{' '}
            <span className="font-mono">{stats.draftCount}</span> brouillons
            {stats.trashedCount > 0 ? (
              <>
                {' '}
                · <span className="font-mono">{stats.trashedCount}</span> corbeille
              </>
            ) : null}
            )
          </h1>
          <p className="text-xs text-admin-text-secondary">
            Modifiez, illustrez, publiez ou mettez à la corbeille vos articles dans les 10 langues : les changements D1 sont servis en direct sans redéploiement.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Mode d'affichage du blog"
            className="flex items-center gap-1 p-1 rounded-lg bg-admin-muted border border-admin-border-strong"
          >
            <button
              type="button"
              onClick={() => {
                setViewMode('list');
                setPreviewArticleSlug(null);
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-display font-semibold transition-colors cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-admin-accent text-white shadow-sm'
                  : 'text-admin-text-secondary hover:text-admin-text'
              }`}
            >
              Articles (<span className="font-mono">{stats.total}</span>)
            </button>
            <button
              type="button"
              data-testid="admin-blog-preview-toggle"
              onClick={() => handleOpenIndexPreview(previewLocale, null)}
              className={`px-3 py-1.5 rounded-md text-xs font-display font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                viewMode === 'preview'
                  ? 'bg-admin-accent text-white shadow-sm'
                  : 'text-admin-text-secondary hover:text-admin-text'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Aperçu Hub</span>
            </button>
          </div>

          {canCreateDraft && (
            <button
              type="button"
              data-testid="admin-blog-open-editor"
              onClick={() => {
                setPreviewArticleSlug(null);
                if (viewMode === 'editor' && editorInitialState?.mode === 'create') {
                  setViewMode('list');
                } else {
                  setEditorInitialState(createEmptyBlogEditorState('fr'));
                  setViewMode('editor');
                }
              }}
              className="px-3.5 py-2 rounded-md text-xs font-display font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer bg-admin-accent hover:opacity-90 text-white shadow"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nouvel article</span>
            </button>
          )}

          {user.isOwner && (
            <button
              type="button"
              onClick={handleImportExistingToD1}
              disabled={syncingD1}
              className="px-3 py-2 rounded-md bg-admin-surface hover:bg-admin-hover border border-admin-border-strong text-xs font-medium text-admin-text transition-colors cursor-pointer disabled:opacity-50"
            >
              {syncingD1 ? 'Synchronisation D1…' : 'Synchroniser D1'}
            </button>
          )}

          <button
            type="button"
            onClick={loadD1BlogArticles}
            disabled={loadingD1}
            aria-label="Actualiser la liste des articles"
            title="Actualiser la liste des articles"
            className="p-2 rounded-md bg-admin-surface hover:bg-admin-hover border border-admin-border-strong text-admin-text transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`w-4 h-4 ${loadingD1 ? 'animate-spin' : ''}`}
            />
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-lg p-3.5 text-xs border flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-700/50 text-emerald-900 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/30 border-red-300 dark:border-red-700/50 text-red-900 dark:text-red-300'
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-admin-text-muted hover:text-admin-text cursor-pointer"
          >
            Fermer
          </button>
        </div>
      )}

      {/* Synthèse statistique (compteurs réels sur les 10 langues) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-admin-surface border border-admin-border rounded-lg p-4 space-y-1">
          <p className="text-xs text-admin-text-muted">Total articles actifs</p>
          <p className="font-mono text-2xl font-bold text-admin-text tabular-nums">
            {stats.total}
          </p>
          <p className="text-xs text-admin-text-secondary">
            {stats.trashedCount > 0
              ? `${stats.trashedCount} en corbeille (masqués)`
              : 'Catalogue éditorial complet'}
          </p>
        </div>

        <div className="bg-admin-surface border border-admin-border rounded-lg p-4 space-y-1">
          <p className="text-xs text-admin-text-muted">Articles publiés</p>
          <p className="font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {stats.publishedCount}
          </p>
          <p className="text-xs text-admin-text-secondary">
            Indexés dans <span className="font-mono">sitemap-index.xml</span> & <span className="font-mono">llms.txt</span>
          </p>
        </div>

        <div className="bg-admin-surface border border-admin-border rounded-lg p-4 space-y-1">
          <p className="text-xs text-admin-text-muted">Articles en brouillon</p>
          <p className="font-mono text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
            {stats.draftCount}
          </p>
          <p className="text-xs text-admin-text-secondary">
            Non indexés publiquement
          </p>
        </div>

        <div className="bg-admin-surface border border-admin-border rounded-lg p-4 space-y-1">
          <p className="text-xs text-admin-text-muted">
            Traductions (Publiées / Brouillons)
          </p>
          <p className="font-mono text-2xl font-bold text-admin-text tabular-nums">
            {stats.publishedTranslationsCount}{' '}
            <span className="text-sm font-normal text-admin-text-muted">
              / {stats.draftTranslationsCount}
            </span>
          </p>
          <p
            data-testid="admin-blog-locale-counts"
            className="text-[11px] text-admin-text-secondary font-mono leading-relaxed"
          >
            {perLocaleStats
              .map((s) => `${s.locale.toUpperCase()}:${s.published}`)
              .join(' · ')}
          </p>
        </div>
      </div>

      {viewMode === 'editor' ? (
        <BlogEditor
          user={user}
          existingArticles={allArticles}
          initialState={editorInitialState}
          onSwitchEditLocale={handleOpenEditArticle}
          onSaved={async (savedId, savedMode) => {
            await loadD1BlogArticles();
            setViewMode('list');
            setFeedback({
              type: 'success',
              message:
                savedMode === 'edit'
                  ? `Article « ${savedId} » mis à jour dans D1 et actif sur le site public.`
                  : `Brouillon « ${savedId} » créé et enregistré dans D1.`,
            });
          }}
          onCancel={() => setViewMode('list')}
        />
      ) : viewMode === 'preview' ? (
        <section
          aria-label="Aperçu interactif BlogIndexView"
          data-testid="admin-blog-index-preview"
          className="bg-admin-surface border border-admin-border rounded-lg overflow-hidden"
        >
          {/* Barre d'outils d'aperçu (toutes les 10 langues) */}
          <div className="px-4 sm:px-6 py-3.5 border-b border-admin-border flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="font-display text-xs font-bold text-admin-text">
                Aperçu :{' '}
                {previewArticleSlug ? 'BlogArticleView' : 'BlogIndexView'}
              </span>
              <span className="text-xs text-admin-text-muted">
                · <span className="font-mono">{previewLocale.toUpperCase()}</span>
              </span>
              {previewArticleSlug && (
                <button
                  type="button"
                  onClick={() => setPreviewArticleSlug(null)}
                  className="px-2.5 py-1 rounded-md bg-admin-muted hover:bg-admin-hover border border-admin-border-strong text-xs text-admin-text cursor-pointer"
                >
                  ← Retour au hub
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Langue de l'aperçu (10 langues)"
                className="flex flex-wrap items-center gap-1 p-1 rounded-lg border border-admin-border"
              >
                {BLOG_HUB_LOCALES.map((loc) => (
                  <button
                    key={loc}
                    type="button"
                    onClick={() => {
                      setPreviewLocale(loc);
                      setPreviewArticleSlug(null);
                    }}
                    className={`px-2 py-1 rounded text-xs font-mono font-semibold cursor-pointer transition-colors ${
                      previewLocale === loc
                        ? 'bg-admin-accent text-white'
                        : 'text-admin-text-secondary hover:text-admin-text'
                    }`}
                  >
                    {loc.toUpperCase()}
                  </button>
                ))}
              </div>

              <a
                href={
                  previewArticleSlug
                    ? getBlogArticlePath(previewLocale, previewArticleSlug)
                    : getBlogHomePath(previewLocale)
                }
                className="px-3 py-1.5 rounded-md bg-admin-muted hover:bg-admin-hover border border-admin-border-strong text-xs text-admin-text inline-flex items-center gap-1.5 transition-colors"
              >
                <span>
                  Ouvrir{' '}
                  <span className="font-mono">
                    {previewArticleSlug
                      ? getBlogArticlePath(previewLocale, previewArticleSlug)
                      : getBlogHomePath(previewLocale)}
                  </span>
                </span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>

              <button
                type="button"
                onClick={() => {
                  setViewMode('list');
                  setPreviewArticleSlug(null);
                }}
                className="px-3 py-1.5 rounded-md bg-admin-muted hover:bg-admin-hover border border-admin-border-strong text-xs text-admin-text cursor-pointer"
              >
                Retour à la liste
              </button>
            </div>
          </div>

          <div className="bg-[#fffaf5] dark:bg-[#140e0a] text-[#1f130b] dark:text-[#fffaf5]">
            {previewArticleSlug ? (
              <BlogArticleView
                locale={previewLocale}
                blogSlug={previewArticleSlug}
                onNavigatePath={handlePreviewNavigatePath}
                onNavigatePage={handlePreviewNavigatePage}
              />
            ) : (
              <BlogIndexView
                locale={previewLocale}
                onNavigatePath={handlePreviewNavigatePath}
                onNavigatePage={handlePreviewNavigatePage}
              />
            )}
          </div>
        </section>
      ) : (
        /* Vue Liste des articles */
        <section className="space-y-4">
          {/* Barre de filtres */}
          <div className="bg-admin-surface border border-admin-border rounded-lg p-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Filtrer par statut de publication"
              className="flex flex-wrap items-center gap-1 p-1 rounded-lg border border-admin-border"
            >
              {(
                [
                  { id: 'all', label: `Tous (${stats.total})` },
                  { id: 'published', label: `Publiés (${stats.publishedCount})` },
                  { id: 'draft', label: `Brouillons (${stats.draftCount})` },
                  { id: 'trashed', label: `Corbeille (${stats.trashedCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`admin-blog-filter-${tab.id}`}
                  onClick={() => setStatusFilter(tab.id)}
                  aria-pressed={statusFilter === tab.id}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-admin-accent text-white shadow-sm'
                      : 'text-admin-text-secondary hover:text-admin-text'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1 max-w-xl">
              <label htmlFor="admin-blog-category-filter" className="sr-only">
                Filtrer par catégorie
              </label>
              <select
                id="admin-blog-category-filter"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3 py-2 rounded-lg bg-admin-muted border border-admin-border-strong text-xs text-admin-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-accent"
              >
                <option value="all">Toutes les catégories</option>
                {BLOG_CATEGORY_KEYS.map((catKey) => (
                  <option key={catKey} value={catKey}>
                    {uiFr.categories[catKey as BlogCategoryKey] || catKey}
                  </option>
                ))}
              </select>

              <label htmlFor="admin-blog-search" className="sr-only">
                Rechercher un article
              </label>
              <input
                id="admin-blog-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filtrer par titre, slug ou ID…"
                className="flex-1 px-3.5 py-2 rounded-lg bg-admin-muted border border-admin-border-strong text-xs text-admin-text placeholder:text-admin-text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-accent"
              />
            </div>
          </div>

          {/* Liste des articles */}
          {filteredArticles.length === 0 ? (
            <div className="bg-admin-surface border border-admin-border rounded-lg p-8 text-center space-y-2">
              <p className="font-display text-sm font-bold text-admin-text">
                {statusFilter === 'trashed'
                  ? 'La corbeille est vide'
                  : 'Aucun article ne correspond aux filtres sélectionnés'}
              </p>
              <p className="text-xs text-admin-text-secondary">
                {statusFilter === 'trashed'
                  ? 'Les articles mis à la corbeille restent restaurables pendant 30 jours.'
                  : 'Essayez de réinitialiser le filtre de statut ou la recherche.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3" data-testid="admin-blog-article-list">
              {filteredArticles.map((art) => {
                const primaryTr =
                  art.translations.find((t) => t.locale === 'fr') ||
                  art.translations.find((t) => t.locale === 'en') ||
                  art.translations[0];
                const primaryPubTr =
                  art.translations.find(
                    (t) => t.locale === 'fr' && t.status === 'published'
                  ) ||
                  art.translations.find(
                    (t) => t.locale === 'en' && t.status === 'published'
                  ) ||
                  art.translations.find((t) => t.status === 'published');
                const isPublished = art.status === 'published';
                const isTrashed = art.status === 'trashed';
                const canEditThis = canEditSpecificBlogArticle(user, art);
                const catLabel =
                  uiFr.categories[art.category as BlogCategoryKey] ||
                  art.category;
                const primaryLocale: BlogLocale =
                  primaryTr && isBlogHubLocale(primaryTr.locale)
                    ? primaryTr.locale
                    : 'fr';
                const canonicalPublicUrl =
                  isPublished &&
                  primaryPubTr &&
                  isBlogHubLocale(primaryPubTr.locale)
                    ? getBlogArticlePath(primaryPubTr.locale, primaryPubTr.slug)
                    : null;

                return (
                  <article
                    key={art.id}
                    data-testid={`admin-blog-article-${art.id}`}
                    className="bg-admin-surface border border-admin-border rounded-lg p-4 sm:p-5 flex flex-col lg:flex-row lg:items-start justify-between gap-4 hover:border-admin-border-strong transition-colors"
                  >
                    <div className="space-y-2 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={
                            isTrashed
                              ? 'text-red-600 dark:text-red-400 font-bold'
                              : isPublished
                                ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                                : 'text-amber-600 dark:text-amber-400 font-bold'
                          }
                        >
                          {isTrashed
                            ? 'Corbeille'
                            : isPublished
                              ? 'Publié'
                              : 'Brouillon'}
                        </span>
                        <span aria-hidden="true" className="text-admin-text-muted">
                          ·
                        </span>
                        <span className="text-admin-text-secondary">
                          {catLabel}
                        </span>
                        <span aria-hidden="true" className="text-admin-text-muted">
                          ·
                        </span>
                        <span className="text-admin-text-muted tabular-nums">
                          Mis à jour le <span className="font-mono">{art.updatedAt}</span>
                        </span>
                        <span aria-hidden="true" className="text-admin-text-muted">
                          ·
                        </span>
                        <span className="text-admin-text-muted">
                          {art.authorName}
                        </span>
                        {art.inD1 && (
                          <>
                            <span
                              aria-hidden="true"
                              className="text-admin-text-muted"
                            >
                              ·
                            </span>
                            <span className="text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>D1</span>
                            </span>
                          </>
                        )}
                        {art.featuredPhotoSrc && (
                          <>
                            <span
                              aria-hidden="true"
                              className="text-admin-text-muted"
                            >
                              ·
                            </span>
                            <span className="text-admin-accent inline-flex items-center gap-1">
                              <ImageIcon className="w-3 h-3" />
                              <span>Photo</span>
                            </span>
                          </>
                        )}
                      </div>

                      <h2 className="font-display text-base font-bold text-admin-text leading-snug">
                        {primaryTr ? primaryTr.title : art.id}
                      </h2>

                      <p className="text-xs text-admin-text-muted truncate">
                        ID : <span className="font-mono">{art.id}</span>
                        {art.primaryToolRoute ? (
                          <>
                            {' '}
                            · Outil :{' '}
                            <span className="font-mono">{art.primaryToolRoute}</span>
                          </>
                        ) : null}
                      </p>

                      {/* Traductions par langue avec édition directe par langue */}
                      <div className="pt-1 flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="text-admin-text-muted mr-1">
                          Langues :
                        </span>
                        {art.translations.map((tr) => {
                          const trPublished =
                            isPublished && tr.status === 'published';
                          const trLocale = isBlogHubLocale(tr.locale)
                            ? tr.locale
                            : null;
                          if (canEditThis && !isTrashed && trLocale) {
                            return (
                              <button
                                key={tr.locale}
                                type="button"
                                onClick={() =>
                                  handleOpenEditArticle(art.id, trLocale)
                                }
                                title={`Modifier la version ${tr.locale.toUpperCase()} (${tr.slug})`}
                                className={`px-2 py-0.5 rounded border text-[11px] font-mono transition-colors cursor-pointer ${
                                  trPublished
                                    ? 'border-emerald-500/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10'
                                    : 'border-admin-border text-admin-text-muted hover:text-admin-text hover:bg-admin-hover'
                                }`}
                              >
                                {tr.locale.toUpperCase()}
                              </button>
                            );
                          }
                          return (
                            <span
                              key={tr.locale}
                              className={`px-2 py-0.5 rounded border text-[11px] font-mono ${
                                trPublished
                                  ? 'border-emerald-500/40 text-emerald-700 dark:text-emerald-400'
                                  : 'border-admin-border text-admin-text-muted'
                              }`}
                              title={`${tr.locale.toUpperCase()} — ${tr.slug} (${tr.status})`}
                            >
                              {tr.locale.toUpperCase()}
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!isTrashed && canEditThis && (
                        <button
                          type="button"
                          disabled={loadingEditorId === art.id}
                          data-testid={`admin-blog-edit-${art.id}`}
                          onClick={() =>
                            handleOpenEditArticle(art.id, primaryLocale)
                          }
                          className="px-3 py-1.5 rounded-md bg-admin-muted hover:bg-admin-hover border border-admin-border-strong text-xs font-semibold text-admin-text inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-admin-accent" />
                          <span>
                            {loadingEditorId === art.id ? 'Ouverture…' : 'Modifier'}
                          </span>
                        </button>
                      )}

                      {!isTrashed && primaryPubTr && isBlogHubLocale(primaryPubTr.locale) && (
                        <button
                          type="button"
                          onClick={() =>
                            handleOpenIndexPreview(
                              primaryPubTr.locale as BlogLocale,
                              primaryPubTr.slug
                            )
                          }
                          className="px-3 py-1.5 rounded-md bg-admin-muted hover:bg-admin-hover border border-admin-border-strong text-xs font-medium text-admin-text inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 text-admin-text-muted" />
                          <span>Aperçu {primaryPubTr.locale.toUpperCase()}</span>
                        </button>
                      )}

                      {canonicalPublicUrl && (
                        <a
                          href={canonicalPublicUrl}
                          className="px-2.5 py-1.5 rounded-md bg-admin-muted hover:bg-admin-hover border border-admin-border-strong text-xs font-mono text-admin-text inline-flex items-center gap-1 transition-colors"
                          title={`Ouvrir ${canonicalPublicUrl}`}
                        >
                          <span>/{primaryPubTr!.locale}/blog</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}

                      {!isTrashed && canPublish && (
                        <button
                          type="button"
                          disabled={busyArticleId === art.id}
                          onClick={() =>
                            handleToggleArticleStatus(art.id, art.status)
                          }
                          className="px-3 py-1.5 rounded-md bg-admin-accent hover:opacity-90 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {busyArticleId === art.id
                            ? '…'
                            : isPublished
                              ? 'Passer en brouillon'
                              : 'Publier'}
                        </button>
                      )}

                      {/* Corbeille avec confirmation en ligne (sans window.confirm) */}
                      {!isTrashed && canDelete && (
                        confirmTrashId === art.id ? (
                          <div
                            role="group"
                            aria-label={`Confirmer la mise à la corbeille de ${art.id}`}
                            className="inline-flex items-center gap-1.5 rounded-md border border-red-400/70 bg-red-50 dark:bg-red-950/30 px-2 py-1"
                          >
                            <button
                              type="button"
                              disabled={busyArticleId === art.id}
                              data-testid={`admin-blog-confirm-trash-${art.id}`}
                              onClick={() => handleTrashOrRestore(art.id, 'trash')}
                              className="px-2 py-0.5 rounded bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                            >
                              Confirmer
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmTrashId(null)}
                              className="px-2 py-0.5 rounded text-xs text-admin-text-secondary hover:text-admin-text cursor-pointer"
                            >
                              Annuler
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            data-testid={`admin-blog-trash-${art.id}`}
                            onClick={() => setConfirmTrashId(art.id)}
                            aria-label={`Mettre à la corbeille ${art.id}`}
                            title="Mettre à la corbeille"
                            className="px-2.5 py-1.5 rounded-md bg-admin-muted hover:bg-red-50 dark:hover:bg-red-950/40 border border-admin-border-strong hover:border-red-400/60 text-xs text-admin-text-secondary hover:text-red-600 dark:hover:text-red-400 inline-flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Corbeille</span>
                          </button>
                        )
                      )}

                      {isTrashed && canDelete && (
                        <button
                          type="button"
                          disabled={busyArticleId === art.id}
                          data-testid={`admin-blog-restore-${art.id}`}
                          onClick={() => handleTrashOrRestore(art.id, 'restore')}
                          className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Restaurer</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
