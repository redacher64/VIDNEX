import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BLOG_CATEGORY_KEYS,
  type BlogCategoryId,
  type BlogCategoryKey,
  type BlogLocale,
  getBlogUiLabels,
} from '../../data/blogArticles';
import { BlogArticleView } from '../../components/BlogArticleView';
import { uploadBlogPhotoFile } from '../../utils/blogImageUpload';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Eye,
  ImageIcon,
  Lock,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
  Upload,
} from './AdminIcons';
import type { AdminUserProfile } from './Login';
import {
  ALL_BLOG_TOOL_OPTIONS,
  ALL_EDITOR_LOCALES,
  type AdminBlogArticleItem,
  type BlogFullEditorFormState,
  type BlogToolKey,
  buildFullArticleSavePayload,
  buildPreviewResolvedArticle,
  canWriteBlogArticle,
  countBlogWords,
  createEmptyBlogEditorState,
  resolveToolRouteForLocale,
  slugifyBlogIdentifier,
} from './blogAdminLogic';

interface BlogEditorProps {
  user: AdminUserProfile;
  existingArticles: readonly AdminBlogArticleItem[];
  initialState?: BlogFullEditorFormState | null;
  onSwitchEditLocale?: (articleId: string, nextLocale: BlogLocale) => Promise<void> | void;
  onSaved?: (articleId: string, mode: 'create' | 'edit') => Promise<void> | void;
  onCreated?: (articleId: string) => Promise<void> | void;
  onCancel: () => void;
}

export const BlogEditor: React.FC<BlogEditorProps> = ({
  user,
  existingArticles,
  initialState,
  onSwitchEditLocale,
  onSaved,
  onCreated,
  onCancel,
}) => {
  const uiFr = getBlogUiLabels('fr');
  const canWrite = canWriteBlogArticle(user);

  const [form, setForm] = useState<BlogFullEditorFormState>(
    () => initialState || createEmptyBlogEditorState('fr')
  );
  const [idManuallyEdited, setIdManuallyEdited] = useState(
    Boolean(initialState?.mode === 'edit')
  );
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(
    Boolean(initialState?.mode === 'edit')
  );

  // Sync if parent switches article/locale while editor stays mounted
  useEffect(() => {
    if (initialState) {
      setForm(initialState);
      setIdManuallyEdited(initialState.mode === 'edit');
      setSlugManuallyEdited(initialState.mode === 'edit');
      setServerError(null);
      setAttemptedSubmit(false);
    }
  }, [initialState]);

  const [showPreview, setShowPreview] = useState(true);
  const [mobilePane, setMobilePane] = useState<'edit' | 'preview'>('edit');
  const [submitting, setSubmitting] = useState(false);
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  // Featured photo upload state
  const [featuredFile, setFeaturedFile] = useState<File | null>(null);
  const [featuredAltDraft, setFeaturedAltDraft] = useState<string>(
    () => initialState?.featuredPhoto?.alt?.[initialState.locale] || ''
  );
  const [featuredCaptionDraft, setFeaturedCaptionDraft] = useState<string>(
    () => initialState?.featuredPhoto?.caption?.[initialState.locale] || ''
  );
  const [uploadingFeatured, setUploadingFeatured] = useState(false);
  const [featuredUploadMsg, setFeaturedUploadMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Keep featured alt/caption inputs aligned when locale or initialState changes
  useEffect(() => {
    setFeaturedAltDraft(form.featuredPhoto?.alt?.[form.locale] || '');
    setFeaturedCaptionDraft(form.featuredPhoto?.caption?.[form.locale] || '');
  }, [form.locale, form.featuredPhoto?.src]);

  // Inline section image upload modal/drawer state
  const [inlineUploaderOpen, setInlineUploaderOpen] = useState(false);
  const [inlineFile, setInlineFile] = useState<File | null>(null);
  const [inlineAlt, setInlineAlt] = useState('');
  const [inlineCaption, setInlineCaption] = useState('');
  const [uploadingInline, setUploadingInline] = useState(false);
  const [inlineUploadError, setInlineUploadError] = useState<string | null>(null);

  const bodyTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const existingSlugsInLocale = useMemo(() => {
    const list: string[] = [];
    for (const art of existingArticles) {
      if (form.mode === 'edit' && art.id === form.articleId) continue;
      for (const tr of art.translations) {
        if (tr.locale === form.locale) {
          list.push(tr.slug.toLowerCase());
        }
      }
    }
    return list;
  }, [existingArticles, form.locale, form.mode, form.articleId]);

  const saveCheck = useMemo(
    () => buildFullArticleSavePayload(form, existingSlugsInLocale),
    [form, existingSlugsInLocale]
  );

  const previewResolved = useMemo(
    () => buildPreviewResolvedArticle(form),
    [form]
  );

  const resolvedToolRoute = useMemo(
    () => resolveToolRouteForLocale(form.toolKey, form.locale),
    [form.toolKey, form.locale]
  );

  const updateField = <K extends keyof BlogFullEditorFormState>(
    key: K,
    value: BlogFullEditorFormState[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleTitleChange = (nextTitle: string) => {
    setForm((prev) => {
      const autoSlug = slugifyBlogIdentifier(nextTitle);
      return {
        ...prev,
        title: nextTitle,
        slug:
          !slugManuallyEdited && !prev.slugLocked ? autoSlug : prev.slug,
        articleId:
          !idManuallyEdited && prev.mode === 'create'
            ? autoSlug
            : prev.articleId,
      };
    });
  };

  const handleLocaleChange = async (nextLocale: BlogLocale) => {
    if (form.mode === 'edit' && onSwitchEditLocale) {
      await onSwitchEditLocale(form.articleId, nextLocale);
      return;
    }
    updateField('locale', nextLocale);
  };

  const insertAtBodyCursor = (snippet: string) => {
    const el = bodyTextareaRef.current;
    if (!el) {
      setForm((prev) => ({
        ...prev,
        bodyMarkdown: prev.bodyMarkdown.trim()
          ? `${prev.bodyMarkdown.trimEnd()}\n\n${snippet}\n`
          : `${snippet}\n`,
      }));
      return;
    }
    const start = el.selectionStart ?? form.bodyMarkdown.length;
    const end = el.selectionEnd ?? form.bodyMarkdown.length;
    const before = form.bodyMarkdown.slice(0, start);
    const after = form.bodyMarkdown.slice(end);
    const prefix = before.trimEnd().length > 0 && !before.endsWith('\n\n') ? '\n\n' : '';
    const suffix = after.trimStart().length > 0 && !after.startsWith('\n\n') ? '\n\n' : '\n';
    const nextValue = `${before}${prefix}${snippet}${suffix}${after}`;
    updateField('bodyMarkdown', nextValue);
  };

  const handleUploadFeaturedPhoto = async () => {
    setFeaturedUploadMsg(null);
    if (!featuredFile) {
      setFeaturedUploadMsg({
        type: 'error',
        text: 'Sélectionnez une image JPG, PNG ou WebP (max 8 Mo).',
      });
      return;
    }
    const cleanAlt = featuredAltDraft.trim();
    if (cleanAlt.length < 3) {
      setFeaturedUploadMsg({
        type: 'error',
        text: `Le texte alternatif (alt) dans la langue ${form.locale.toUpperCase()} est obligatoire avant le téléversement.`,
      });
      return;
    }

    setUploadingFeatured(true);
    try {
      const uploaded = await uploadBlogPhotoFile({
        file: featuredFile,
        alt: cleanAlt,
        mode: 'featured',
      });
      setForm((prev) => {
        const nextAlt = {
          ...(prev.featuredPhoto?.alt || {}),
          [prev.locale]: cleanAlt,
        };
        const nextCaption = {
          ...(prev.featuredPhoto?.caption || {}),
        };
        if (featuredCaptionDraft.trim()) {
          nextCaption[prev.locale] = featuredCaptionDraft.trim();
        } else {
          delete nextCaption[prev.locale];
        }
        return {
          ...prev,
          featuredPhoto: {
            src: uploaded.src,
            width: uploaded.width,
            height: uploaded.height,
            alt: nextAlt,
            ...(Object.keys(nextCaption).length > 0
              ? { caption: nextCaption }
              : {}),
          },
        };
      });
      setFeaturedFile(null);
      setFeaturedUploadMsg({
        type: 'success',
        text: `Photo enregistrée (${uploaded.width}×${uploaded.height} WebP · ${Math.round(uploaded.sizeBytes / 1024)} Ko).`,
      });
    } catch (err) {
      setFeaturedUploadMsg({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Erreur lors du téléversement de la photo.',
      });
    } finally {
      setUploadingFeatured(false);
    }
  };

  const handleFeaturedAltOrCaptionEdit = (
    nextAlt: string,
    nextCaption: string
  ) => {
    setFeaturedAltDraft(nextAlt);
    setFeaturedCaptionDraft(nextCaption);
    setForm((prev) => {
      if (!prev.featuredPhoto) return prev;
      const altMap = { ...(prev.featuredPhoto.alt || {}) };
      if (nextAlt.trim()) {
        altMap[prev.locale] = nextAlt.trim();
      } else {
        delete altMap[prev.locale];
      }
      const captionMap = { ...(prev.featuredPhoto.caption || {}) };
      if (nextCaption.trim()) {
        captionMap[prev.locale] = nextCaption.trim();
      } else {
        delete captionMap[prev.locale];
      }
      return {
        ...prev,
        featuredPhoto: {
          ...prev.featuredPhoto,
          alt: altMap,
          ...(Object.keys(captionMap).length > 0 ? { caption: captionMap } : {}),
        },
      };
    });
  };

  const handleUploadInlineImage = async () => {
    setInlineUploadError(null);
    if (!inlineFile) {
      setInlineUploadError('Sélectionnez une image JPG, PNG ou WebP.');
      return;
    }
    const cleanAlt = inlineAlt.trim();
    if (cleanAlt.length < 3) {
      setInlineUploadError(
        'Le texte alternatif (alt) est obligatoire (min 3 caractères).'
      );
      return;
    }

    setUploadingInline(true);
    try {
      const uploaded = await uploadBlogPhotoFile({
        file: inlineFile,
        alt: cleanAlt,
        mode: 'inline',
      });
      const safeAlt = cleanAlt.replace(/[\[\]]/g, '');
      const cleanCap = inlineCaption.trim().replace(/"/g, "'");
      const mdImage = cleanCap
        ? `![${safeAlt}](${uploaded.src} "${cleanCap}")`
        : `![${safeAlt}](${uploaded.src})`;
      insertAtBodyCursor(mdImage);
      setInlineFile(null);
      setInlineAlt('');
      setInlineCaption('');
      setInlineUploaderOpen(false);
    } catch (err) {
      setInlineUploadError(
        err instanceof Error
          ? err.message
          : "Impossible d'envoyer l'image."
      );
    } finally {
      setUploadingInline(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttemptedSubmit(true);
    setServerError(null);

    if (!canWrite) {
      setServerError(
        "Accès refusé : le droit blog.write ou blog.edit_all est requis pour enregistrer cet article."
      );
      return;
    }

    if (!saveCheck.valid) {
      setServerError(
        saveCheck.errors[0]?.message ||
          'Veuillez corriger les champs signalés avant d’enregistrer.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/blog', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(saveCheck.payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setServerError(
          data.message ||
            "Impossible d'enregistrer l'article dans la base D1."
        );
        return;
      }
      const savedId = String(saveCheck.payload.id || form.articleId);
      if (onSaved) {
        await onSaved(savedId, form.mode);
      } else if (onCreated) {
        await onCreated(savedId);
      }
    } catch {
      setServerError(
        "Erreur réseau lors de l'enregistrement dans D1."
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!canWrite) {
    return (
      <div
        data-testid="admin-blog-editor-denied"
        className="bg-admin-surface border border-red-300 dark:border-red-800/70 rounded-lg p-6 text-center space-y-3"
      >
        <div className="w-10 h-10 rounded-lg bg-red-100 dark:bg-red-950/70 text-red-700 dark:text-red-400 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-5 h-5" />
        </div>
        <h2 className="font-display text-base font-bold text-admin-text">
          Droit d’écriture requis
        </h2>
        <p className="text-xs text-admin-text-secondary max-w-md mx-auto">
          Votre compte (<span className="font-mono">{user.login}</span>) ne dispose pas des permissions{' '}
          <code className="font-mono">blog.write</code> ou <code className="font-mono">blog.edit_all</code>.
        </p>
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 rounded-md bg-admin-muted hover:bg-admin-hover border border-admin-border-strong text-xs text-admin-text cursor-pointer"
        >
          Retourner à la liste des articles
        </button>
      </div>
    );
  }

  const metaTitleLen = [...form.metaTitle.trim()].length;
  const metaDescLen = [...form.metaDescription.trim()].length;
  const quickAnswerWords = countBlogWords(form.quickAnswer);

  return (
    <section
      aria-label="Éditeur d’article Blog D1"
      data-testid="admin-blog-editor"
      className="bg-admin-surface border border-admin-border rounded-lg p-4 sm:p-6 space-y-5"
    >
      {/* En-tête de l'éditeur */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-admin-border pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-admin-text-muted">
            <Edit3 className="w-3.5 h-3.5 text-admin-text-muted" />
            <span>Éditeur Blog D1</span>
            <span aria-hidden="true">·</span>
            <span>
              Mode :{' '}
              <strong className="text-admin-text">
                {form.mode === 'edit' ? 'Modification' : 'Nouveau brouillon'}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Langue : <span className="font-mono">{form.locale.toUpperCase()}</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Auteur : <span className="font-mono">{user.login}</span>
            </span>
          </div>
          <h2 className="font-display text-lg font-bold text-admin-text">
            {form.mode === 'edit'
              ? `Modifier : ${form.title || form.articleId}`
              : 'Nouveau brouillon d’article'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Bascule aperçu côte à côte (desktop) */}
          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            data-testid="admin-blog-editor-toggle-preview"
            className="hidden xl:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-admin-muted hover:bg-admin-hover border border-admin-border-strong text-xs text-admin-text cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{showPreview ? 'Masquer aperçu' : 'Aperçu côte à côte'}</span>
          </button>

          {/* Onglets Mobile/Tablet */}
          <div
            role="group"
            aria-label="Affichage mobile de l'éditeur"
            className="flex xl:hidden items-center gap-1 p-1 rounded-md bg-admin-muted border border-admin-border-strong"
          >
            <button
              type="button"
              onClick={() => setMobilePane('edit')}
              className={`px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${
                mobilePane === 'edit'
                  ? 'bg-admin-accent text-white'
                  : 'text-admin-text-secondary'
              }`}
            >
              Édition
            </button>
            <button
              type="button"
              onClick={() => setMobilePane('preview')}
              className={`px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${
                mobilePane === 'preview'
                  ? 'bg-admin-accent text-white'
                  : 'text-admin-text-secondary'
              }`}
            >
              Aperçu
            </button>
          </div>

          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 rounded-md bg-admin-muted hover:bg-admin-hover border border-admin-border-strong text-xs text-admin-text cursor-pointer"
          >
            Annuler et fermer
          </button>
        </div>
      </div>

      {serverError && (
        <div
          role="alert"
          data-testid="admin-blog-editor-error"
          className="rounded-lg p-3.5 bg-red-50 dark:bg-red-950/30 border border-red-300 dark:border-red-700/60 text-xs text-red-900 dark:text-red-300 flex items-center gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400" />
          <span>{serverError}</span>
        </div>
      )}

      {/* Layout responsive : formulaire à gauche, aperçu temps réel BlogArticleView à droite */}
      <div
        className={`grid grid-cols-1 gap-6 ${
          showPreview ? 'xl:grid-cols-12' : ''
        }`}
      >
        <form
          onSubmit={handleSubmit}
          noValidate
          className={`space-y-5 ${
            showPreview ? 'xl:col-span-7' : ''
          } ${mobilePane === 'preview' ? 'hidden xl:block' : 'block'}`}
        >
          {/* Ligne 1 : Titre H1 & Langue (10 langues) */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="md:col-span-3 space-y-1.5">
              <label
                htmlFor="admin-blog-editor-title"
                className="block text-xs font-semibold text-admin-text"
              >
                Titre de l’article (H1) *
              </label>
              <input
                id="admin-blog-editor-title"
                type="text"
                required
                value={form.title}
                onChange={(e) => handleTitleChange(e.target.value)}
                placeholder="Ex. : Comment vérifier le débit binaire d’une vidéo TikTok"
                className="w-full px-3.5 py-2.5 rounded-lg bg-admin-muted border border-admin-border-strong text-xs text-admin-text placeholder:text-admin-text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-accent"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="admin-blog-editor-locale"
                className="block text-xs font-semibold text-admin-text"
              >
                Langue (10 langues) *
              </label>
              <select
                id="admin-blog-editor-locale"
                value={form.locale}
                onChange={(e) => handleLocaleChange(e.target.value as BlogLocale)}
                className="w-full px-3 py-2.5 rounded-lg bg-admin-muted border border-admin-border-strong text-xs text-admin-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-accent"
              >
                {ALL_EDITOR_LOCALES.map((loc) => (
                  <option key={loc.code} value={loc.code}>
                    {loc.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Ligne 2 : Slug (verrouillé après publication), ID, Catégorie, Outil logique */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="admin-blog-editor-slug"
                  className="font-semibold text-admin-text inline-flex items-center gap-1"
                >
                  <span>Slug URL (sans année) *</span>
                  {form.slugLocked && (
                    <Lock className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                  )}
                </label>
                {form.slugLocked && (
                  <span className="text-[11px] text-amber-600 dark:text-amber-400">
                    Verrouillé (publié)
                  </span>
                )}
              </div>
              <input
                id="admin-blog-editor-slug"
                type="text"
                required
                disabled={form.slugLocked}
                value={form.slug}
                onChange={(e) => {
                  setSlugManuallyEdited(true);
                  updateField('slug', e.target.value.toLowerCase());
                }}
                placeholder="verifier-debit-binaire-video-tiktok"
                className="w-full px-3.5 py-2 rounded-lg bg-admin-muted border border-admin-border-strong text-xs font-mono text-admin-text placeholder:text-admin-text-muted disabled:opacity-65 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-accent"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="admin-blog-editor-id"
                className="block text-xs font-semibold text-admin-text"
              >
                Identifiant D1 (<span className="font-mono">articleId</span>) *
              </label>
              <input
                id="admin-blog-editor-id"
                type="text"
                required
                disabled={form.mode === 'edit'}
                value={form.articleId}
                onChange={(e) => {
                  setIdManuallyEdited(true);
                  updateField('articleId', e.target.value.toLowerCase());
                }}
                placeholder="verifier-debit-binaire-video-tiktok"
                className="w-full px-3.5 py-2 rounded-lg bg-admin-muted border border-admin-border-strong text-xs font-mono text-admin-text placeholder:text-admin-text-muted disabled:opacity-65 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-accent"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="admin-blog-editor-category"
                className="block text-xs font-semibold text-admin-text"
              >
                Catégorie *
              </label>
              <select
                id="admin-blog-editor-category"
                value={form.category}
                onChange={(e) =>
                  updateField('category', e.target.value as BlogCategoryId)
                }
                className="w-full px-3 py-2 rounded-lg bg-admin-muted border border-admin-border-strong text-xs text-admin-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-accent"
              >
                {BLOG_CATEGORY_KEYS.map((catKey) => (
                  <option key={catKey} value={catKey}>
                    {uiFr.categories[catKey as BlogCategoryKey] || catKey}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="admin-blog-editor-tool"
                className="block text-xs font-semibold text-admin-text"
              >
                Outil associé (résolu en <span className="font-mono">{form.locale.toUpperCase()}</span>)
              </label>
              <select
                id="admin-blog-editor-tool"
                value={form.toolKey}
                onChange={(e) =>
                  updateField('toolKey', e.target.value as BlogToolKey)
                }
                className="w-full px-3 py-2 rounded-lg bg-admin-muted border border-admin-border-strong text-xs text-admin-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-accent"
              >
                {ALL_BLOG_TOOL_OPTIONS.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label} ({resolveToolRouteForLocale(opt.key, form.locale)})
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-admin-text-muted font-mono truncate">
                Route cible : {resolvedToolRoute}
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-admin-text cursor-pointer">
            <input
              type="checkbox"
              checked={form.featured}
              onChange={(e) => updateField('featured', e.target.checked)}
              className="rounded border-admin-border-strong accent-orange-600"
            />
            <span>Article mis en avant (carte vedette du hub blog)</span>
          </label>

          {/* Photo principale (1200x630 WebP, recadrage centré) */}
          <div className="rounded-lg border border-admin-border p-4 space-y-3 bg-admin-muted/40">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-admin-accent" />
                <h3 className="font-display text-xs font-bold text-admin-text">
                  Photo d’en-tête (1200×630 WebP · recadrage centré)
                </h3>
              </div>
              {form.featuredPhoto && (
                <button
                  type="button"
                  onClick={() => {
                    updateField('featuredPhoto', null);
                    setFeaturedAltDraft('');
                    setFeaturedCaptionDraft('');
                    setFeaturedUploadMsg(null);
                  }}
                  className="text-xs text-red-600 dark:text-red-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Retirer (revenir au schéma SVG)</span>
                </button>
              )}
            </div>

            {form.featuredPhoto && (
              <div className="flex flex-col sm:flex-row gap-3 items-start">
                <img
                  src={form.featuredPhoto.src}
                  alt={featuredAltDraft || form.title || 'Aperçu photo principale'}
                  width={240}
                  height={126}
                  decoding="async"
                  className="w-48 aspect-[1200/630] object-cover rounded-md border border-admin-border bg-admin-surface shrink-0"
                />
                <div className="text-xs text-admin-text-secondary space-y-1 min-w-0">
                  <p className="font-mono text-[11px] truncate text-admin-text">
                    {form.featuredPhoto.src}
                  </p>
                  <p>
                    Dimensions :{' '}
                    <span className="font-mono">
                      {form.featuredPhoto.width}×{form.featuredPhoto.height}
                    </span>{' '}
                    · Utilisée pour l’en-tête, les cartes, <code className="font-mono">og:image</code> et JSON-LD.
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="admin-blog-featured-alt"
                  className="block text-xs font-semibold text-admin-text"
                >
                  Texte alternatif (alt en {form.locale.toUpperCase()}) {form.featuredPhoto ? '*' : ''}
                </label>
                <input
                  id="admin-blog-featured-alt"
                  type="text"
                  value={featuredAltDraft}
                  onChange={(e) =>
                    handleFeaturedAltOrCaptionEdit(
                      e.target.value,
                      featuredCaptionDraft
                    )
                  }
                  placeholder="Description précise de la photo pour le SEO et l’accessibilité"
                  className="w-full px-3 py-2 rounded-md bg-admin-surface border border-admin-border-strong text-xs text-admin-text"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="admin-blog-featured-caption"
                  className="block text-xs font-semibold text-admin-text"
                >
                  Légende (optionnelle, en {form.locale.toUpperCase()})
                </label>
                <input
                  id="admin-blog-featured-caption"
                  type="text"
                  value={featuredCaptionDraft}
                  onChange={(e) =>
                    handleFeaturedAltOrCaptionEdit(
                      featuredAltDraft,
                      e.target.value
                    )
                  }
                  placeholder="Ex. : Comparatif MP4 sur mobile et ordinateur"
                  className="w-full px-3 py-2 rounded-md bg-admin-surface border border-admin-border-strong text-xs text-admin-text"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <input
                id="admin-blog-featured-file"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setFeaturedFile(e.target.files?.[0] || null)}
                className="text-xs text-admin-text-secondary file:mr-2 file:py-1.5 file:px-3 file:rounded-md file:border file:border-admin-border-strong file:bg-admin-surface file:text-xs file:text-admin-text file:cursor-pointer"
              />
              <button
                type="button"
                disabled={uploadingFeatured}
                onClick={handleUploadFeaturedPhoto}
                className="px-3 py-1.5 rounded-md bg-admin-accent hover:opacity-90 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {uploadingFeatured
                    ? 'Compression & envoi…'
                    : 'Téléverser en WebP 1200×630'}
                </span>
              </button>
            </div>

            {featuredUploadMsg && (
              <p
                role="status"
                className={`text-xs ${
                  featuredUploadMsg.type === 'success'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {featuredUploadMsg.text}
              </p>
            )}
          </div>

          {/* SEO : Meta Title, Meta Description, Mots-clés, Intention */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="admin-blog-editor-meta-title"
                  className="font-semibold text-admin-text"
                >
                  Meta Title SEO (max 60 car.) *
                </label>
                <span
                  className={`font-mono tabular-nums ${
                    metaTitleLen > 0 && metaTitleLen <= 60
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {metaTitleLen} / 60
                </span>
              </div>
              <input
                id="admin-blog-editor-meta-title"
                type="text"
                required
                value={form.metaTitle}
                onChange={(e) => updateField('metaTitle', e.target.value)}
                placeholder="Débit binaire vidéo TikTok : Guide qualité MP4"
                className="w-full px-3.5 py-2 rounded-lg bg-admin-muted border border-admin-border-strong text-xs text-admin-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-accent"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="admin-blog-editor-keyword"
                className="block text-xs font-semibold text-admin-text"
              >
                Mot-clé principal (<span className="font-mono">primaryKeyword</span>)
              </label>
              <input
                id="admin-blog-editor-keyword"
                type="text"
                value={form.primaryKeyword}
                onChange={(e) => updateField('primaryKeyword', e.target.value)}
                placeholder="debit binaire video tiktok mp4"
                className="w-full px-3.5 py-2 rounded-lg bg-admin-muted border border-admin-border-strong text-xs text-admin-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-accent"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="admin-blog-editor-secondary-keywords"
                className="block text-xs font-semibold text-admin-text"
              >
                Mots-clés secondaires (séparés par virgules)
              </label>
              <input
                id="admin-blog-editor-secondary-keywords"
                type="text"
                value={form.secondaryKeywordsText}
                onChange={(e) =>
                  updateField('secondaryKeywordsText', e.target.value)
                }
                placeholder="bitrate tiktok, mp4 h264, qualité vidéo"
                className="w-full px-3.5 py-2 rounded-lg bg-admin-muted border border-admin-border-strong text-xs text-admin-text"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="admin-blog-editor-intent"
                className="block text-xs font-semibold text-admin-text"
              >
                Intention de recherche (<span className="font-mono">searchIntent</span>)
              </label>
              <input
                id="admin-blog-editor-intent"
                type="text"
                value={form.searchIntent}
                onChange={(e) => updateField('searchIntent', e.target.value)}
                placeholder="informational / troubleshooting"
                className="w-full px-3.5 py-2 rounded-lg bg-admin-muted border border-admin-border-strong text-xs text-admin-text"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="admin-blog-editor-meta-desc"
                  className="font-semibold text-admin-text"
                >
                  Meta Description SEO (90 à 150 car.) *
                </label>
                <span
                  className={`font-mono tabular-nums ${
                    metaDescLen >= 90 && metaDescLen <= 150
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {metaDescLen} / 150
                </span>
              </div>
              <textarea
                id="admin-blog-editor-meta-desc"
                rows={3}
                required
                value={form.metaDescription}
                onChange={(e) => updateField('metaDescription', e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg bg-admin-muted border border-admin-border-strong text-xs text-admin-text"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="admin-blog-editor-excerpt"
                className="block text-xs font-semibold text-admin-text"
              >
                Extrait / Chapeau (<span className="font-mono">excerpt</span>) *
              </label>
              <textarea
                id="admin-blog-editor-excerpt"
                rows={3}
                required
                value={form.excerpt}
                onChange={(e) => updateField('excerpt', e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg bg-admin-muted border border-admin-border-strong text-xs text-admin-text"
              />
            </div>
          </div>

          {/* Réponse rapide (40-60 mots) & Introduction */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="admin-blog-editor-quick-answer"
                  className="font-semibold text-admin-text"
                >
                  Réponse rapide (cible 40–60 mots)
                </label>
                <span
                  className={`font-mono tabular-nums ${
                    quickAnswerWords === 0
                      ? 'text-admin-text-muted'
                      : quickAnswerWords >= 40 && quickAnswerWords <= 60
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {quickAnswerWords} mots
                </span>
              </div>
              <textarea
                id="admin-blog-editor-quick-answer"
                rows={3}
                value={form.quickAnswer}
                onChange={(e) => updateField('quickAnswer', e.target.value)}
                placeholder="Résumé direct en 40 à 60 mots pour les extraits optimisés…"
                className="w-full px-3.5 py-2 rounded-lg bg-admin-muted border border-admin-border-strong text-xs text-admin-text"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="admin-blog-editor-intro"
                className="block text-xs font-semibold text-admin-text"
              >
                Introduction (paragraphes séparés par ligne vide)
              </label>
              <textarea
                id="admin-blog-editor-intro"
                rows={3}
                value={form.introductionText}
                onChange={(e) => updateField('introductionText', e.target.value)}
                placeholder="Premier paragraphe d’introduction…&#10;&#10;Second paragraphe de contexte…"
                className="w-full px-3.5 py-2 rounded-lg bg-admin-muted border border-admin-border-strong text-xs text-admin-text"
              />
            </div>
          </div>

          {/* Corps Markdown restreint + Insérer une image */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="admin-blog-editor-body"
                className="text-xs font-semibold text-admin-text"
              >
                Corps de l’article (Markdown restreint : ## H2, ### H3, listes, étapes 1., tableaux, images locales, :::conseil) *
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    insertAtBodyCursor(
                      '## Nouvelle section\n\nDéveloppez votre explication ici.'
                    )
                  }
                  className="px-2 py-1 rounded-md bg-admin-muted hover:bg-admin-hover border border-admin-border text-xs text-admin-text cursor-pointer"
                >
                  + H2
                </button>
                <button
                  type="button"
                  onClick={() =>
                    insertAtBodyCursor(
                      '### Sous-section\n\nPrécisez le détail technique.'
                    )
                  }
                  className="px-2 py-1 rounded-md bg-admin-muted hover:bg-admin-hover border border-admin-border text-xs text-admin-text cursor-pointer"
                >
                  + H3
                </button>
                <button
                  type="button"
                  onClick={() =>
                    insertAtBodyCursor('1. Étape 1\n2. Étape 2\n3. Étape 3')
                  }
                  className="px-2 py-1 rounded-md bg-admin-muted hover:bg-admin-hover border border-admin-border text-xs text-admin-text cursor-pointer"
                >
                  + Étapes
                </button>
                <button
                  type="button"
                  onClick={() =>
                    insertAtBodyCursor(
                      '| Critère | Option A | Option B |\n| --- | --- | --- |\n| Qualité | 1080p | 720p |'
                    )
                  }
                  className="px-2 py-1 rounded-md bg-admin-muted hover:bg-admin-hover border border-admin-border text-xs text-admin-text cursor-pointer"
                >
                  + Tableau
                </button>
                <button
                  type="button"
                  onClick={() =>
                    insertAtBodyCursor(
                      ':::conseil\nAstuce technique importante à retenir.\n:::'
                    )
                  }
                  className="px-2 py-1 rounded-md bg-admin-muted hover:bg-admin-hover border border-admin-border text-xs text-admin-text cursor-pointer"
                >
                  + Conseil
                </button>
                <button
                  type="button"
                  data-testid="admin-blog-insert-image-toggle"
                  onClick={() => {
                    setInlineUploaderOpen((v) => !v);
                    setInlineUploadError(null);
                  }}
                  className="px-2.5 py-1 rounded-md bg-admin-accent/15 hover:bg-admin-accent/25 border border-admin-accent/40 text-xs font-semibold text-admin-accent inline-flex items-center gap-1 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Insérer une image</span>
                </button>
                <span className="text-xs text-admin-text-muted tabular-nums ml-1">
                  <span className="font-mono">{saveCheck.wordCount}</span> mots
                </span>
              </div>
            </div>

            {/* Panneau d'insertion d'image dans le corps */}
            {inlineUploaderOpen && (
              <div
                data-testid="admin-blog-inline-image-panel"
                className="rounded-lg border border-admin-accent/40 bg-admin-muted/60 p-3.5 space-y-3"
              >
                <p className="text-xs font-semibold text-admin-text">
                  Téléverser une image dans le corps (WebP max 1600 px · ≤ 400 Ko)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={inlineAlt}
                    onChange={(e) => setInlineAlt(e.target.value)}
                    placeholder="Texte alternatif (alt) obligatoire *"
                    className="px-3 py-1.5 rounded-md bg-admin-surface border border-admin-border-strong text-xs text-admin-text"
                  />
                  <input
                    type="text"
                    value={inlineCaption}
                    onChange={(e) => setInlineCaption(e.target.value)}
                    placeholder="Légende (optionnelle)"
                    className="px-3 py-1.5 rounded-md bg-admin-surface border border-admin-border-strong text-xs text-admin-text"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => setInlineFile(e.target.files?.[0] || null)}
                    className="text-xs text-admin-text-secondary file:mr-2 file:py-1 file:px-2.5 file:rounded file:border file:border-admin-border-strong file:bg-admin-surface file:text-xs file:text-admin-text file:cursor-pointer"
                  />
                  <button
                    type="button"
                    disabled={uploadingInline}
                    onClick={handleUploadInlineImage}
                    className="px-3 py-1.5 rounded-md bg-admin-accent text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {uploadingInline ? 'Envoi…' : 'Téléverser & insérer'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setInlineUploaderOpen(false)}
                    className="px-2.5 py-1.5 rounded-md bg-admin-surface border border-admin-border text-xs text-admin-text-secondary cursor-pointer"
                  >
                    Fermer
                  </button>
                </div>
                {inlineUploadError && (
                  <p className="text-xs text-red-600 dark:text-red-400">
                    {inlineUploadError}
                  </p>
                )}
              </div>
            )}

            <textarea
              ref={bodyTextareaRef}
              id="admin-blog-editor-body"
              rows={11}
              required
              value={form.bodyMarkdown}
              onChange={(e) => updateField('bodyMarkdown', e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-admin-muted border border-admin-border-strong text-xs font-mono text-admin-text leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-accent"
            />
          </div>

          {/* FAQ (4-5 Q/A, 40-60 mots) */}
          <div className="rounded-lg border border-admin-border p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-xs font-bold text-admin-text">
                FAQ ({form.faq.length} question{form.faq.length > 1 ? 's' : ''} · cible 4–5 Q/R de 40–60 mots)
              </h3>
              <button
                type="button"
                onClick={() =>
                  updateField('faq', [...form.faq, { question: '', answer: '' }])
                }
                className="px-2.5 py-1 rounded-md bg-admin-muted hover:bg-admin-hover border border-admin-border-strong text-xs text-admin-text inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Ajouter Q/R</span>
              </button>
            </div>
            {form.faq.length === 0 ? (
              <p className="text-xs text-admin-text-muted">
                Aucune question FAQ ajoutée pour cette langue.
              </p>
            ) : (
              <div className="space-y-3">
                {form.faq.map((item, idx) => {
                  const ansWords = countBlogWords(item.answer);
                  return (
                    <div
                      key={idx}
                      className="rounded-md border border-admin-border bg-admin-muted/40 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-admin-text-muted">
                          Question #{idx + 1}
                        </span>
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[11px] font-mono tabular-nums ${
                              ansWords >= 40 && ansWords <= 60
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {ansWords} mots
                          </span>
                          <button
                            type="button"
                            aria-label={`Supprimer la question FAQ ${idx + 1}`}
                            onClick={() =>
                              updateField(
                                'faq',
                                form.faq.filter((_, i) => i !== idx)
                              )
                            }
                            className="text-red-600 dark:text-red-400 hover:opacity-80 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <input
                        type="text"
                        value={item.question}
                        onChange={(e) => {
                          const next = [...form.faq];
                          next[idx] = { ...next[idx], question: e.target.value };
                          updateField('faq', next);
                        }}
                        placeholder="Question fréquente…"
                        className="w-full px-3 py-1.5 rounded-md bg-admin-surface border border-admin-border-strong text-xs text-admin-text"
                      />
                      <textarea
                        rows={2}
                        value={item.answer}
                        onChange={(e) => {
                          const next = [...form.faq];
                          next[idx] = { ...next[idx], answer: e.target.value };
                          updateField('faq', next);
                        }}
                        placeholder="Réponse concise (40 à 60 mots)…"
                        className="w-full px-3 py-1.5 rounded-md bg-admin-surface border border-admin-border-strong text-xs text-admin-text"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Liens internes & Sources externes */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Liens internes */}
            <div className="rounded-lg border border-admin-border p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-xs font-bold text-admin-text">
                  Liens internes ({form.internalLinks.length})
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    updateField('internalLinks', [
                      ...form.internalLinks,
                      {
                        label: '',
                        route: resolvedToolRoute,
                        description: '',
                      },
                    ])
                  }
                  className="px-2 py-1 rounded-md bg-admin-muted hover:bg-admin-hover border border-admin-border-strong text-xs text-admin-text inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>Lien</span>
                </button>
              </div>
              {form.internalLinks.map((link, idx) => (
                <div
                  key={idx}
                  className="rounded-md border border-admin-border bg-admin-muted/40 p-2.5 space-y-1.5"
                >
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={link.label}
                      onChange={(e) => {
                        const next = [...form.internalLinks];
                        next[idx] = { ...next[idx], label: e.target.value };
                        updateField('internalLinks', next);
                      }}
                      placeholder="Libellé du lien"
                      className="flex-1 px-2.5 py-1 rounded bg-admin-surface border border-admin-border-strong text-xs text-admin-text"
                    />
                    <button
                      type="button"
                      aria-label={`Supprimer le lien interne ${idx + 1}`}
                      onClick={() =>
                        updateField(
                          'internalLinks',
                          form.internalLinks.filter((_, i) => i !== idx)
                        )
                      }
                      className="text-red-600 dark:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={link.route || (link.platformKey ? resolveToolRouteForLocale(link.platformKey as BlogToolKey, form.locale) : '')}
                    onChange={(e) => {
                      const next = [...form.internalLinks];
                      next[idx] = {
                        ...next[idx],
                        route: e.target.value,
                        targetType: undefined,
                        platformKey: undefined,
                        targetArticleId: undefined,
                      };
                      updateField('internalLinks', next);
                    }}
                    placeholder="/fr/blog/..."
                    className="w-full px-2.5 py-1 rounded bg-admin-surface border border-admin-border-strong text-xs font-mono text-admin-text"
                  />
                </div>
              ))}
            </div>

            {/* Sources externes HTTPS */}
            <div className="rounded-lg border border-admin-border p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-xs font-bold text-admin-text">
                  Sources externes ({form.sources.length})
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    updateField('sources', [
                      ...form.sources,
                      { title: '', publisher: '', url: 'https://' },
                    ])
                  }
                  className="px-2 py-1 rounded-md bg-admin-muted hover:bg-admin-hover border border-admin-border-strong text-xs text-admin-text inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>Source</span>
                </button>
              </div>
              {form.sources.map((src, idx) => (
                <div
                  key={idx}
                  className="rounded-md border border-admin-border bg-admin-muted/40 p-2.5 space-y-1.5"
                >
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={src.title}
                      onChange={(e) => {
                        const next = [...form.sources];
                        next[idx] = { ...next[idx], title: e.target.value };
                        updateField('sources', next);
                      }}
                      placeholder="Titre de la source"
                      className="flex-1 px-2.5 py-1 rounded bg-admin-surface border border-admin-border-strong text-xs text-admin-text"
                    />
                    <button
                      type="button"
                      aria-label={`Supprimer la source ${idx + 1}`}
                      onClick={() =>
                        updateField(
                          'sources',
                          form.sources.filter((_, i) => i !== idx)
                        )
                      }
                      className="text-red-600 dark:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      value={src.publisher}
                      onChange={(e) => {
                        const next = [...form.sources];
                        next[idx] = { ...next[idx], publisher: e.target.value };
                        updateField('sources', next);
                      }}
                      placeholder="Éditeur (ex. MDN)"
                      className="px-2.5 py-1 rounded bg-admin-surface border border-admin-border-strong text-xs text-admin-text"
                    />
                    <input
                      type="url"
                      value={src.url}
                      onChange={(e) => {
                        const next = [...form.sources];
                        next[idx] = { ...next[idx], url: e.target.value };
                        updateField('sources', next);
                      }}
                      placeholder="https://..."
                      className="px-2.5 py-1 rounded bg-admin-surface border border-admin-border-strong text-xs font-mono text-admin-text"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* État de validation SEO en direct */}
          {(attemptedSubmit || form.title.trim().length > 0) && (
            <div className="rounded-lg border border-admin-border p-3.5 space-y-2 text-xs">
              {saveCheck.valid ? (
                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-semibold">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    Validation SEO, Markdown et photos conforme — prêt à enregistrer dans D1.
                  </span>
                </div>
              ) : (
                <div className="space-y-1 text-amber-600 dark:text-amber-400">
                  <p className="font-semibold">
                    Critères requis avant enregistrement (
                    <span className="font-mono">{saveCheck.errors.length}</span>) :
                  </p>
                  <ul className="list-disc list-inside space-y-0.5 text-admin-text-secondary">
                    {saveCheck.errors.map((err, i) => (
                      <li key={`${err.code}-${i}`}>{err.message}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Boutons d'action */}
          <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-admin-border">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2.5 rounded-md bg-admin-muted hover:bg-admin-hover border border-admin-border-strong text-xs text-admin-text cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={submitting}
              data-testid="admin-blog-editor-submit"
              className="px-5 py-2.5 rounded-md bg-admin-accent hover:opacity-90 text-white text-xs font-display font-semibold inline-flex items-center gap-2 shadow cursor-pointer disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>
                {submitting
                  ? 'Enregistrement dans D1…'
                  : form.mode === 'edit'
                    ? 'Enregistrer les modifications dans D1'
                    : 'Enregistrer le brouillon dans D1'}
              </span>
            </button>
          </div>
        </form>

        {/* Aperçu en direct côte à côte avec le vrai composant BlogArticleView */}
        {showPreview && (
          <aside
            aria-label="Aperçu en direct de l’article"
            data-testid="admin-blog-editor-live-preview"
            className={`xl:col-span-5 border border-admin-border rounded-lg overflow-hidden bg-[#fffaf5] dark:bg-[#140e0a] text-[#1f130b] dark:text-[#fffaf5] ${
              mobilePane === 'preview' ? 'block' : 'hidden xl:block'
            }`}
          >
            <div className="px-4 py-2.5 bg-admin-surface border-b border-admin-border flex items-center justify-between text-xs text-admin-text-secondary">
              <span className="font-semibold text-admin-text inline-flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-admin-accent" />
                <span>Aperçu en direct</span>
              </span>
              <span className="font-mono text-[11px] truncate max-w-[220px]">
                {previewResolved.canonicalPath}
              </span>
            </div>
            <div className="max-h-[78vh] overflow-y-auto">
              <BlogArticleView
                locale={form.locale}
                blogSlug={form.slug || 'apercu'}
                overrideResolved={previewResolved}
                onNavigatePath={() => {}}
                onNavigatePage={() => {}}
              />
            </div>
          </aside>
        )}
      </div>
    </section>
  );
};
