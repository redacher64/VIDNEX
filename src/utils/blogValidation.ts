/**
 * Validation commune (API `/api/admin/blog` + build `scripts/verify-seo.mjs`)
 * et convertisseur Markdown restreint <-> `BlogContentSection[]` sans HTML brut.
 */

import type {
  BlogArticle,
  BlogContentSection,
  BlogExternalSource,
  BlogFaqItem,
  BlogFeaturedPhoto,
  BlogInternalLink,
  BlogLocale,
  BlogTocItem,
} from '../data/blogArticles.ts';

export const BLOG_META_TITLE_MAX_LENGTH = 60;
export const BLOG_META_DESCRIPTION_MIN_LENGTH = 120;
export const BLOG_META_DESCRIPTION_MAX_LENGTH = 155;

export interface ParsedMarkdownLink {
  label: string;
  href: string;
  isExternal: boolean;
  rel?: 'noopener noreferrer';
  target?: '_blank';
}

export interface RestrictedMarkdownResult {
  tableOfContents: BlogTocItem[];
  content: BlogContentSection[];
  sections: BlogContentSection[];
  links: ParsedMarkdownLink[];
  externalLinks: ParsedMarkdownLink[];
  wordCount: number;
  hasH1: boolean;
  hasRawHtml: boolean;
  insecureExternalLinks: string[];
  invalidImages: string[];
  missingImageAlts: number;
  errors: Array<{ code: string; message: string }>;
}

export interface BlogValidationIssue {
  code:
    | 'INVALID_SLUG_FORMAT'
    | 'SLUG_CONTAINS_YEAR'
    | 'DUPLICATE_SLUG_IN_LOCALE'
    | 'SLUG_NOT_UNIQUE_IN_LOCALE'
    | 'MISSING_TITLE'
    | 'META_TITLE_EMPTY'
    | 'META_TITLE_TOO_LONG'
    | 'META_DESCRIPTION_OUT_OF_RANGE'
    | 'META_DESCRIPTION_LENGTH_INVALID'
    | 'H1_IN_BODY'
    | 'H1_FORBIDDEN_IN_BODY'
    | 'RAW_HTML_FORBIDDEN'
    | 'INSECURE_EXTERNAL_LINK'
    | 'EXTERNAL_LINK_MUST_BE_HTTPS'
    | 'INVALID_IMAGE_URL'
    | 'MISSING_IMAGE_ALT'
    | 'INVALID_FEATURED_PHOTO';
  field: string;
  message: string;
}

export interface BlogValidationWarning {
  code:
    | 'SHORT_BODY_LENGTH'
    | 'SHORT_WORD_COUNT'
    | 'MISSING_OR_SHORT_FAQ'
    | 'MISSING_FAQ'
    | 'MISSING_SOURCES';
  field: string;
  message: string;
}

export interface BlogValidationResult {
  valid: boolean;
  errors: BlogValidationIssue[];
  warnings: BlogValidationWarning[];
  parsedMarkdown: RestrictedMarkdownResult;
}

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const YEAR_IN_SLUG_REGEX = /(?:^|-)(?:19\d{2}|20\d{2})(?:-|$)/;
const RAW_HTML_TAG_REGEX =
  /<\s*\/?\s*[a-zA-Z][a-zA-Z0-9:-]*(?:\s+[^>]*)?>|<!--[\s\S]*?-->/;
const STATIC_BLOG_IMAGE_REGEX =
  /^\/blog\/[a-z0-9][a-z0-9/_-]*\.(?:webp|png|jpe?g)$/i;
const MEDIA_BLOG_IMAGE_REGEX =
  /^\/media\/blog\/[a-z0-9_-]{8,64}(?:\.webp)?$/i;
const MARKDOWN_IMAGE_LINE_REGEX =
  /^!\[([^\]]*)\]\(\s*([^\s)]+)(?:\s+"([^"]*)")?\s*\)$/;

/**
 * Vérifie qu'un chemin d'image d'article est strictement de même origine
 * (`/blog/*.webp|jpg|jpeg|png` ou `/media/blog/<id>`), sans SVG, sans URL externe,
 * sans `data:`, sans `javascript:` et sans traversée de répertoire (`..`).
 */
export function isValidSameOriginBlogImageSrc(
  rawSrc: string | undefined | null
): boolean {
  if (!rawSrc || typeof rawSrc !== 'string') return false;
  const src = rawSrc.trim();
  if (!src || src.length > 256) return false;
  if (!src.startsWith('/') || src.startsWith('//')) return false;
  if (src.includes('..') || src.includes('\\') || src.includes('?') || src.includes('#')) {
    return false;
  }
  if (/\.svgz?$/i.test(src)) return false;
  return STATIC_BLOG_IMAGE_REGEX.test(src) || MEDIA_BLOG_IMAGE_REGEX.test(src);
}

/**
 * Vérifie si une chaîne contient du HTML brut.
 */
export function containsRawHtml(input: string | undefined | null): boolean {
  if (!input) return false;
  const stripped = input.replace(/`[^`]*`/g, '');
  return RAW_HTML_TAG_REGEX.test(stripped);
}

/**
 * Génère un identifiant d'ancre propre à partir d'un titre H2.
 */
export function slugifyHeadingId(heading: string, index = 1): string {
  const normalized = heading
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || `section-${index}`;
}

/**
 * Analyse et valide les liens Markdown `[label](url)` dans une ligne de texte.
 * - Rejette les schémas dangereux ou HTTP non chiffrés sur les liens externes.
 * - Ajoute automatiquement `rel="noopener noreferrer"` et `target="_blank"` aux liens externes `https://`.
 */
export function normalizeMarkdownLinksInText(
  rawText: string,
  collectedLinks: ParsedMarkdownLink[],
  insecureLinks: string[]
): string {
  return rawText.replace(
    /\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g,
    (_full, rawLabel: string, rawHref: string) => {
      const label = rawLabel.trim();
      const href = rawHref.trim();

      if (href.startsWith('/') && !href.startsWith('//')) {
        collectedLinks.push({
          label,
          href,
          isExternal: false,
        });
        return `[${label}](${href})`;
      }

      if (/^https:\/\//i.test(href)) {
        try {
          const u = new URL(href);
          const isInternalDomain =
            u.hostname === 'vidnex.space' || u.hostname === 'www.vidnex.space';
          if (isInternalDomain) {
            collectedLinks.push({
              label,
              href: u.toString(),
              isExternal: false,
            });
            return `[${label}](${u.toString()})`;
          }
          collectedLinks.push({
            label,
            href: u.toString(),
            isExternal: true,
            rel: 'noopener noreferrer',
            target: '_blank',
          });
          return `[${label}](${u.toString()}){rel="noopener noreferrer" target="_blank"}`;
        } catch {
          insecureLinks.push(href);
          return label;
        }
      }

      insecureLinks.push(href);
      return label;
    }
  );
}

/**
 * Convertit un document Markdown restreint (H2, H3, paragraphes, listes, tableaux,
 * liens, bloc « conseil ») vers la structure `BlogContentSection[]` existante,
 * sans aucun HTML brut et sans modifier `BlogArticleView`.
 */
export function parseRestrictedBlogMarkdown(
  markdown: string
): RestrictedMarkdownResult {
  const raw = String(markdown || '').replace(/\r\n/g, '\n');
  const hasRawHtml = containsRawHtml(raw);
  const lines = raw.split('\n');

  let hasH1 = false;
  const links: ParsedMarkdownLink[] = [];
  const insecureExternalLinks: string[] = [];
  const invalidImages: string[] = [];
  let missingImageAlts = 0;
  const sections: BlogContentSection[] = [];
  const tableOfContents: BlogTocItem[] = [];
  const usedIds = new Set<string>();

  let currentSection: BlogContentSection | null = null;
  let currentSubheadingIndex = -1;

  const ensureSection = (): BlogContentSection => {
    if (!currentSection) {
      const id = 'overview';
      usedIds.add(id);
      currentSection = {
        id,
        heading: 'Overview',
        paragraphs: [],
      };
      sections.push(currentSection);
      tableOfContents.push({ id, heading: currentSection.heading });
    }
    return currentSection;
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Détection stricte de H1 (# Titre) interdit dans le corps
    if (/^#\s+\S/.test(trimmed)) {
      hasH1 = true;
      i++;
      continue;
    }

    // Section H2 (## Titre)
    const h2Match = trimmed.match(/^##\s+(.+)$/);
    if (h2Match) {
      const rawHeading = h2Match[1].trim().replace(/\s+#+\s*$/, '');
      const heading = normalizeMarkdownLinksInText(
        rawHeading,
        links,
        insecureExternalLinks
      );
      let baseId = slugifyHeadingId(rawHeading, sections.length + 1);
      let uniqueId = baseId;
      let suffix = 2;
      while (usedIds.has(uniqueId)) {
        uniqueId = `${baseId}-${suffix++}`;
      }
      usedIds.add(uniqueId);

      currentSection = {
        id: uniqueId,
        heading,
        paragraphs: [],
      };
      sections.push(currentSection);
      tableOfContents.push({ id: uniqueId, heading });
      currentSubheadingIndex = -1;
      i++;
      continue;
    }

    // Sous-titre H3 (### Sous-titre)
    const h3Match = trimmed.match(/^###\s+(.+)$/);
    if (h3Match) {
      const sec = ensureSection();
      const subTitle = normalizeMarkdownLinksInText(
        h3Match[1].trim().replace(/\s+#+\s*$/, ''),
        links,
        insecureExternalLinks
      );
      if (!sec.subheadings) {
        sec.subheadings = [];
      }
      sec.subheadings.push({
        title: subTitle,
        body: '',
      });
      if (!sec.subSections) {
        sec.subSections = [];
      }
      sec.subSections.push({
        heading: subTitle,
        title: subTitle,
      });
      currentSubheadingIndex = sec.subSections.length - 1;
      i++;
      continue;
    }

    // Bloc « conseil » : :::conseil [Label] ... ::: ou :::tip [Label] ... :::
    const calloutStart = trimmed.match(
      /^:::\s*(?:conseil|tip|astuce)(?:\s+(.+))?$/i
    );
    if (calloutStart) {
      const sec = ensureSection();
      const label = (calloutStart[1] || 'Conseil technique').trim();
      const bodyLines: string[] = [];
      i++;
      while (i < lines.length && !/^:::\s*$/.test(lines[i].trim())) {
        const cl = lines[i].trim();
        if (cl) {
          bodyLines.push(
            normalizeMarkdownLinksInText(cl, links, insecureExternalLinks)
          );
        }
        i++;
      }
      if (i < lines.length && /^:::\s*$/.test(lines[i].trim())) {
        i++;
      }
      const text = bodyLines.join(' ').trim();
      if (text) {
        sec.technicalCallout = { label, text };
        sec.proTip = text;
        if (
          currentSubheadingIndex >= 0 &&
          sec.subSections &&
          sec.subSections[currentSubheadingIndex]
        ) {
          sec.subSections[currentSubheadingIndex].callout = text;
        }
      }
      continue;
    }

    // Bloc « conseil » alternatif en citation : > [!TIP] ou > **Conseil :**
    if (/^>\s*(?:\[!TIP\]|\*\*Conseil\s*:?\*\*|Conseil\s*:)/i.test(trimmed)) {
      const sec = ensureSection();
      const firstLineClean = trimmed
        .replace(/^>\s*(?:\[!TIP\]|\*\*Conseil\s*:?\*\*|Conseil\s*:)\s*/i, '')
        .trim();
      const bodyLines: string[] = firstLineClean ? [firstLineClean] : [];
      i++;
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        const subLine = lines[i].trim().replace(/^>\s?/, '').trim();
        if (subLine) bodyLines.push(subLine);
        i++;
      }
      const text = normalizeMarkdownLinksInText(
        bodyLines.join(' ').trim(),
        links,
        insecureExternalLinks
      );
      if (text) {
        sec.technicalCallout = {
          label: 'Conseil technique',
          text,
        };
        sec.proTip = text;
        if (
          currentSubheadingIndex >= 0 &&
          sec.subSections &&
          sec.subSections[currentSubheadingIndex]
        ) {
          sec.subSections[currentSubheadingIndex].callout = text;
        }
      }
      continue;
    }

    // Tableau Markdown : | Col 1 | Col 2 |
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      const tableLines: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim().startsWith('|') &&
        lines[i].trim().endsWith('|')
      ) {
        tableLines.push(lines[i].trim());
        i++;
      }
      if (tableLines.length >= 2) {
        const parseRow = (rowLine: string): string[] =>
          rowLine
            .slice(1, -1)
            .split('|')
            .map((cell) =>
              normalizeMarkdownLinksInText(
                cell.trim(),
                links,
                insecureExternalLinks
              )
            );

        const headers = parseRow(tableLines[0]);
        const isSeparator = /^\|?[\s:-]+\|[\s|:-]*$/.test(tableLines[1]);
        const dataLines = isSeparator ? tableLines.slice(2) : tableLines.slice(1);
        const rows = dataLines.map(parseRow);
        const sec = ensureSection();
        sec.table = { headers, rows };
        if (
          currentSubheadingIndex >= 0 &&
          sec.subSections &&
          sec.subSections[currentSubheadingIndex]
        ) {
          sec.subSections[currentSubheadingIndex].table = { headers, rows };
        }
      }
      continue;
    }

    // Image Markdown restreinte : ![alt](src "caption") ou ![alt](src)
    const imageMatch = trimmed.match(MARKDOWN_IMAGE_LINE_REGEX);
    if (imageMatch) {
      const alt = (imageMatch[1] || '').trim();
      const src = (imageMatch[2] || '').trim();
      const caption = (imageMatch[3] || '').trim();
      if (!alt) {
        missingImageAlts++;
      }
      if (!isValidSameOriginBlogImageSrc(src)) {
        invalidImages.push(src);
      } else if (alt) {
        const sec = ensureSection();
        sec.image = {
          src,
          width: 1200,
          height: 675,
          alt,
          ...(caption ? { caption } : {}),
        };
      }
      i++;
      continue;
    }

    // Liste numérotée (1. étape)
    if (/^\d+\.\s+/.test(trimmed)) {
      const sec = ensureSection();
      if (!sec.orderedSteps) {
        sec.orderedSteps = [];
      }
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const stepText = lines[i].trim().replace(/^\d+\.\s+/, '').trim();
        if (stepText) {
          sec.orderedSteps.push(
            normalizeMarkdownLinksInText(stepText, links, insecureExternalLinks)
          );
        }
        i++;
      }
      continue;
    }

    // Liste à puces (- item ou * item)
    if (/^[-*]\s+/.test(trimmed)) {
      const sec = ensureSection();
      if (!sec.bullets) {
        sec.bullets = [];
      }
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^[-*]\s+/, '').trim();
        if (itemText) {
          sec.bullets.push(
            normalizeMarkdownLinksInText(itemText, links, insecureExternalLinks)
          );
        }
        i++;
      }
      continue;
    }

    // Paragraphe standard (regroupe les lignes consécutives non spéciales)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const l = lines[i].trim();
      if (
        !l ||
        /^#{1,6}\s+/.test(l) ||
        /^:::\s*/.test(l) ||
        /^>\s*/.test(l) ||
        /^[-*]\s+/.test(l) ||
        /^\d+\.\s+/.test(l) ||
        MARKDOWN_IMAGE_LINE_REGEX.test(l) ||
        (l.startsWith('|') && l.endsWith('|'))
      ) {
        break;
      }
      paraLines.push(l);
      i++;
    }

    if (paraLines.length > 0) {
      const sec = ensureSection();
      const paragraphText = normalizeMarkdownLinksInText(
        paraLines.join(' ').trim(),
        links,
        insecureExternalLinks
      );
      if (
        currentSubheadingIndex >= 0 &&
        sec.subheadings &&
        sec.subheadings[currentSubheadingIndex]
      ) {
        const prev = sec.subheadings[currentSubheadingIndex].body;
        sec.subheadings[currentSubheadingIndex].body = prev
          ? `${prev} ${paragraphText}`
          : paragraphText;
        sec.paragraphs.push(
          `${sec.subheadings[currentSubheadingIndex].title} — ${paragraphText}`
        );
      } else {
        sec.paragraphs.push(paragraphText);
      }
    }
  }

  const plainWords = raw
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/[#*|:`>-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const errors: Array<{ code: string; message: string }> = [];
  if (hasRawHtml) {
    errors.push({
      code: 'RAW_HTML_FORBIDDEN',
      message: 'Le HTML brut est strictement interdit dans les articles.',
    });
  }
  if (hasH1) {
    errors.push({
      code: 'H1_FORBIDDEN_IN_BODY',
      message: 'Les titres H1 (# ...) sont interdits dans le corps de l’article : utilisez uniquement H2 (##) et H3 (###).',
    });
  }
  if (insecureExternalLinks.length > 0) {
    errors.push({
      code: 'EXTERNAL_LINK_MUST_BE_HTTPS',
      message: 'Les liens externes doivent obligatoirement utiliser le protocole chiffré HTTPS.',
    });
  }
  if (invalidImages.length > 0) {
    errors.push({
      code: 'INVALID_IMAGE_URL',
      message: `Image non autorisée (${invalidImages[0]}) : utilisez uniquement un chemin de même origine (/blog/*.webp|jpg|png ou /media/blog/<id>), jamais d'URL externe ni de SVG.`,
    });
  }
  if (missingImageAlts > 0) {
    errors.push({
      code: 'MISSING_IMAGE_ALT',
      message: 'Chaque image dans le corps de l’article doit posséder un texte alternatif (alt) non vide.',
    });
  }

  const externalLinks = links.filter((l) => l.isExternal);

  return {
    tableOfContents,
    content: sections,
    sections,
    links,
    externalLinks,
    wordCount: plainWords.length,
    hasH1,
    hasRawHtml,
    insecureExternalLinks,
    invalidImages,
    missingImageAlts,
    errors,
  };
}

/**
 * Convertit un tableau existant `BlogContentSection[]` en Markdown restreint canonique
 * (utilisé notamment lors de l'import des articles existants de `blogArticles.ts` vers D1).
 */
export function sectionsToRestrictedMarkdown(
  sections: BlogContentSection[]
): string {
  if (!Array.isArray(sections) || sections.length === 0) return '';
  const blocks: string[] = [];

  for (const sec of sections) {
    blocks.push(`## ${sec.heading.trim()}`);

    if (Array.isArray(sec.paragraphs)) {
      for (const p of sec.paragraphs) {
        if (p && p.trim()) {
          blocks.push(p.trim());
        }
      }
    }

    if (sec.image && sec.image.src && sec.image.alt) {
      const safeAlt = sec.image.alt.replace(/[\[\]]/g, '').trim();
      const safeCaption = sec.image.caption
        ? sec.image.caption.replace(/"/g, "'").trim()
        : '';
      blocks.push(
        safeCaption
          ? `![${safeAlt}](${sec.image.src.trim()} "${safeCaption}")`
          : `![${safeAlt}](${sec.image.src.trim()})`
      );
    }

    if (Array.isArray(sec.subheadings)) {
      for (const sub of sec.subheadings) {
        if (sub?.title) {
          blocks.push(`### ${sub.title.trim()}`);
          if (sub.body && sub.body.trim()) {
            blocks.push(sub.body.trim());
          }
        }
      }
    }

    if (Array.isArray(sec.orderedSteps) && sec.orderedSteps.length > 0) {
      blocks.push(
        sec.orderedSteps.map((step, idx) => `${idx + 1}. ${step.trim()}`).join('\n')
      );
    }

    if (Array.isArray(sec.bullets) && sec.bullets.length > 0) {
      blocks.push(sec.bullets.map((b) => `- ${b.trim()}`).join('\n'));
    }

    if (
      sec.table &&
      Array.isArray(sec.table.headers) &&
      sec.table.headers.length > 0
    ) {
      const headerRow = `| ${sec.table.headers.join(' | ')} |`;
      const sepRow = `| ${sec.table.headers.map(() => '---').join(' | ')} |`;
      const bodyRows = (sec.table.rows || []).map(
        (r) => `| ${r.join(' | ')} |`
      );
      blocks.push([headerRow, sepRow, ...bodyRows].join('\n'));
    }

    if (sec.technicalCallout && sec.technicalCallout.text) {
      const label = sec.technicalCallout.label || 'Conseil technique';
      blocks.push(
        `:::conseil ${label}\n${sec.technicalCallout.text.trim()}\n:::`
      );
    } else if (sec.proTip && sec.proTip.trim()) {
      blocks.push(`:::conseil Conseil technique\n${sec.proTip.trim()}\n:::`);
    }
  }

  return blocks.join('\n\n');
}

export interface ValidateBlogTranslationParams {
  locale: string;
  slug: string;
  title: string;
  excerpt?: string;
  metaTitle: string;
  metaDescription: string;
  bodyMarkdown: string;
  faq?: BlogFaqItem[];
  sources?: BlogExternalSource[];
  internalLinks?: BlogInternalLink[];
  featuredPhoto?: BlogFeaturedPhoto | null;
  existingSlugsInLocale?: Iterable<string>;
}

/**
 * Validation commune utilisée par l'API `/api/admin/blog` et par le build (`verify-seo.mjs`).
 * - Erreurs bloquantes : format du slug, présence d'une année dans le slug, unicité du slug par langue,
 *   `metaTitle <= 60`, `metaDescription` 120..155, H1 dans le corps, HTML brut, lien externe non-HTTPS.
 * - Avertissements non bloquants : longueur du corps, FAQ et sources.
 */
export function validateBlogTranslationInput(
  params: ValidateBlogTranslationParams
): BlogValidationResult {
  const errors: BlogValidationIssue[] = [];
  const warnings: BlogValidationWarning[] = [];

  const slug = String(params.slug || '').trim();
  const title = String(params.title || '').trim();
  const excerpt = String(params.excerpt || '').trim();
  const metaTitle = String(params.metaTitle || '').trim();
  const metaDescription = String(params.metaDescription || '').trim();
  const bodyMarkdown = String(params.bodyMarkdown || '');
  const faq = Array.isArray(params.faq) ? params.faq : [];
  const sources = Array.isArray(params.sources) ? params.sources : [];

  // 1. Validation du slug (lettres latines minuscules, chiffres et tirets, sans année, unique par langue)
  if (!slug || !SLUG_REGEX.test(slug)) {
    errors.push({
      code: 'INVALID_SLUG_FORMAT',
      field: 'slug',
      message:
        'Le slug doit contenir uniquement des lettres latines minuscules (a-z), des chiffres (0-9) et des tirets (-).',
    });
  } else if (YEAR_IN_SLUG_REGEX.test(slug)) {
    errors.push({
      code: 'SLUG_CONTAINS_YEAR',
      field: 'slug',
      message:
        'Le slug ne doit contenir aucune année (ex. 2025, 2026) afin de rester pérenne.',
    });
  }

  if (params.existingSlugsInLocale) {
    const existingSet = new Set(
      Array.from(params.existingSlugsInLocale, (s) => s.trim().toLowerCase())
    );
    if (slug && existingSet.has(slug.toLowerCase())) {
      errors.push({
        code: 'SLUG_NOT_UNIQUE_IN_LOCALE',
        field: 'slug',
        message: `Le slug "${slug}" est déjà utilisé pour la langue "${params.locale}".`,
      });
    }
  }

  // 2. Titre
  if (!title) {
    errors.push({
      code: 'MISSING_TITLE',
      field: 'title',
      message: 'Le titre de la traduction est obligatoire.',
    });
  }

  // 3. metaTitle <= 60 caractères
  const metaTitleLen = [...metaTitle].length;
  if (metaTitleLen === 0) {
    errors.push({
      code: 'META_TITLE_EMPTY',
      field: 'metaTitle',
      message: 'Le metaTitle est obligatoire.',
    });
  } else if (metaTitleLen > BLOG_META_TITLE_MAX_LENGTH) {
    errors.push({
      code: 'META_TITLE_TOO_LONG',
      field: 'metaTitle',
      message: `Le metaTitle dépasse ${BLOG_META_TITLE_MAX_LENGTH} caractères (${metaTitleLen}/${BLOG_META_TITLE_MAX_LENGTH}).`,
    });
  }

  // 4. metaDescription entre 120 et 155 caractères
  const metaDescLen = [...metaDescription].length;
  if (
    metaDescLen < BLOG_META_DESCRIPTION_MIN_LENGTH ||
    metaDescLen > BLOG_META_DESCRIPTION_MAX_LENGTH
  ) {
    errors.push({
      code: 'META_DESCRIPTION_LENGTH_INVALID',
      field: 'metaDescription',
      message: `La metaDescription doit compter entre ${BLOG_META_DESCRIPTION_MIN_LENGTH} et ${BLOG_META_DESCRIPTION_MAX_LENGTH} caractères (actuellement ${metaDescLen}).`,
    });
  }

  // 5. Analyse du Markdown restreint (H1 interdit, HTML brut interdit, liens externes HTTPS)
  const parsedMarkdown = parseRestrictedBlogMarkdown(bodyMarkdown);

  if (parsedMarkdown.hasH1) {
    errors.push({
      code: 'H1_FORBIDDEN_IN_BODY',
      field: 'body_markdown',
      message:
        'Les titres H1 (# ...) sont interdits dans le corps de l’article : utilisez uniquement H2 (##) et H3 (###).',
    });
  }

  const hasHtmlInFields =
    parsedMarkdown.hasRawHtml ||
    containsRawHtml(title) ||
    containsRawHtml(excerpt) ||
    containsRawHtml(metaTitle) ||
    containsRawHtml(metaDescription) ||
    faq.some(
      (f) => containsRawHtml(f?.question) || containsRawHtml(f?.answer)
    );

  if (hasHtmlInFields) {
    errors.push({
      code: 'RAW_HTML_FORBIDDEN',
      field: 'body_markdown',
      message: 'Le HTML brut est strictement interdit dans les articles.',
    });
  }

  const insecureSources = sources
    .map((s) => String(s?.url || '').trim())
    .filter((u) => u && !/^https:\/\//i.test(u));

  if (
    parsedMarkdown.insecureExternalLinks.length > 0 ||
    insecureSources.length > 0
  ) {
    errors.push({
      code: 'EXTERNAL_LINK_MUST_BE_HTTPS',
      field: 'body_markdown',
      message:
        'Tous les liens externes doivent utiliser exclusivement le protocole sécurisé https://.',
    });
  }

  if (parsedMarkdown.invalidImages.length > 0) {
    errors.push({
      code: 'INVALID_IMAGE_URL',
      field: 'body_markdown',
      message: `Image non autorisée (${parsedMarkdown.invalidImages[0]}) : seul un chemin de même origine (/blog/*.webp|jpg|png ou /media/blog/<id>) sans SVG est accepté.`,
    });
  }

  if (parsedMarkdown.missingImageAlts > 0) {
    errors.push({
      code: 'MISSING_IMAGE_ALT',
      field: 'body_markdown',
      message:
        'Chaque image intégrée dans le corps doit avoir un texte alternatif (alt) renseigné.',
    });
  }

  if (params.featuredPhoto && params.featuredPhoto.src) {
    const fp = params.featuredPhoto;
    const localeKey = params.locale as BlogLocale;
    const altInLocale = String(fp.alt?.[localeKey] || '').trim();
    if (!isValidSameOriginBlogImageSrc(fp.src)) {
      errors.push({
        code: 'INVALID_FEATURED_PHOTO',
        field: 'featuredPhoto',
        message:
          'La photo d’en-tête doit utiliser un chemin de même origine (/blog/*.webp|jpg|png ou /media/blog/<id>), jamais un lien externe ni un SVG.',
      });
    }
    if (!Number.isFinite(fp.width) || fp.width <= 0 || !Number.isFinite(fp.height) || fp.height <= 0) {
      errors.push({
        code: 'INVALID_FEATURED_PHOTO',
        field: 'featuredPhoto',
        message: 'La photo d’en-tête doit déclarer des dimensions width et height valides.',
      });
    }
    if (!altInLocale) {
      errors.push({
        code: 'MISSING_IMAGE_ALT',
        field: 'featuredPhoto',
        message: `Le texte alternatif (alt) de la photo d’en-tête est obligatoire pour la langue "${params.locale}".`,
      });
    }
  }

  // 6. Avertissements non bloquants (longueur, FAQ, sources)
  if (parsedMarkdown.wordCount < 250) {
    warnings.push({
      code: 'SHORT_WORD_COUNT',
      field: 'body_markdown',
      message: `Contenu court (${parsedMarkdown.wordCount} mots). Il est recommandé de rédiger au moins 250 mots.`,
    });
  }

  if (faq.length === 0) {
    warnings.push({
      code: 'MISSING_FAQ',
      field: 'faq',
      message:
        'Aucune question FAQ renseignée (avertissement non bloquant).',
    });
  }

  if (sources.length === 0) {
    warnings.push({
      code: 'MISSING_SOURCES',
      field: 'sources',
      message:
        'Aucune source externe renseignée (avertissement non bloquant).',
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    parsedMarkdown,
  };
}

/**
 * Valide l'ensemble du dépôt statique `BLOG_ARTICLES` lors du build (`verify-seo.mjs`).
 */
export function validateStaticBlogRepository(articles: BlogArticle[]): {
  valid: boolean;
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];
  const slugsByLocale = new Map<string, Set<string>>();

  for (const article of articles) {
    for (const [locale, tr] of Object.entries(article.translations)) {
      if (!tr) continue;
      if (tr.translationStatus !== 'published' || article.status !== 'published') {
        continue;
      }
      const existing = slugsByLocale.get(locale) || new Set<string>();
      const bodyMd = sectionsToRestrictedMarkdown(tr.content);
      const res = validateBlogTranslationInput({
        locale,
        slug: tr.localizedSlug,
        title: tr.title,
        excerpt: tr.excerpt,
        metaTitle: tr.metaTitle,
        metaDescription: tr.metaDescription,
        bodyMarkdown: bodyMd,
        faq: tr.faq,
        sources: tr.sources,
        internalLinks: tr.internalLinks,
        featuredPhoto: article.featuredPhoto,
        existingSlugsInLocale: existing,
      });
      existing.add(tr.localizedSlug.toLowerCase());
      slugsByLocale.set(locale, existing);

      for (const err of res.errors) {
        errors.push(`[${article.id}:${locale}] ${err.code}: ${err.message}`);
      }
      for (const warn of res.warnings) {
        warnings.push(`[${article.id}:${locale}] ${warn.code}: ${warn.message}`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
