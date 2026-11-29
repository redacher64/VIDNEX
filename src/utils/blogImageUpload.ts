/**
 * Client-side image preparation & upload utility for VIDNEX Blog photos.
 * - Accepts JPG, PNG, WebP up to 8 MB.
 * - Strips EXIF metadata by re-encoding through an HTMLCanvasElement.
 * - `featured` mode: centered cover crop to exact 1200x630 (OpenGraph & article hero ratio).
 * - `inline` mode: proportional scale to max 1600px width (never upscales).
 * - Encodes to WebP (~0.80 quality, stepping down automatically to guarantee <= 400 KB).
 */

export const MAX_SOURCE_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB
export const MAX_UPLOADED_WEBP_BYTES = 400 * 1024; // 400 KB
export const FEATURED_PHOTO_WIDTH = 1200;
export const FEATURED_PHOTO_HEIGHT = 630;
export const INLINE_PHOTO_MAX_WIDTH = 1600;

const ALLOWED_INPUT_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export type BlogImageUploadMode = 'featured' | 'inline';

export interface PreparedBlogWebpImage {
  blob: Blob;
  width: number;
  height: number;
  sizeBytes: number;
  quality: number;
}

export interface UploadedBlogMediaResult {
  id: string;
  src: string;
  width: number;
  height: number;
  sizeBytes: number;
  alt: string;
}

/**
 * Pure geometry calculator for centered cover crop (featured) or proportional resize (inline).
 */
export function computeBlogImageCropAndTarget(
  srcWidth: number,
  srcHeight: number,
  mode: BlogImageUploadMode
): {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dw: number;
  dh: number;
} {
  const safeW = Math.max(1, Math.round(srcWidth));
  const safeH = Math.max(1, Math.round(srcHeight));

  if (mode === 'featured') {
    const targetRatio = FEATURED_PHOTO_WIDTH / FEATURED_PHOTO_HEIGHT;
    const srcRatio = safeW / safeH;
    let sx = 0;
    let sy = 0;
    let sw = safeW;
    let sh = safeH;

    if (srcRatio > targetRatio) {
      // Source is wider than 1200:630 -> crop horizontally centered
      sw = Math.round(safeH * targetRatio);
      sx = Math.max(0, Math.round((safeW - sw) / 2));
    } else if (srcRatio < targetRatio) {
      // Source is taller than 1200:630 -> crop vertically centered
      sh = Math.round(safeW / targetRatio);
      sy = Math.max(0, Math.round((safeH - sh) / 2));
    }

    return {
      sx,
      sy,
      sw: Math.max(1, sw),
      sh: Math.max(1, sh),
      dw: FEATURED_PHOTO_WIDTH,
      dh: FEATURED_PHOTO_HEIGHT,
    };
  }

  // Inline mode: scale down proportionally to max 1600px wide, never upscale
  const scale = safeW > INLINE_PHOTO_MAX_WIDTH ? INLINE_PHOTO_MAX_WIDTH / safeW : 1;
  return {
    sx: 0,
    sy: 0,
    sw: safeW,
    sh: safeH,
    dw: Math.max(1, Math.round(safeW * scale)),
    dh: Math.max(1, Math.round(safeH * scale)),
  };
}

export function validateSourceImageFile(file: File): string | null {
  if (!file) {
    return 'Aucun fichier image sélectionné.';
  }
  const mime = (file.type || '').toLowerCase();
  const ext = (file.name || '').toLowerCase();
  if (mime.includes('svg') || ext.endsWith('.svg')) {
    return 'Les fichiers SVG ne sont pas autorisés pour les photos éditoriales (JPG, PNG ou WebP uniquement).';
  }
  if (!ALLOWED_INPUT_MIMES.has(mime)) {
    return 'Format non supporté : sélectionnez une image JPG, PNG ou WebP.';
  }
  if (file.size <= 0) {
    return 'Le fichier sélectionné est vide.';
  }
  if (file.size > MAX_SOURCE_IMAGE_BYTES) {
    return 'Image trop volumineuse : la taille source maximale est de 8 Mo.';
  }
  return null;
}

function loadImageElementFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Impossible de décoder cette image. Vérifiez que le fichier n'est pas corrompu."));
    };
    img.src = objectUrl;
  });
}

function canvasToWebpBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Échec de la compression WebP dans le navigateur.'));
          return;
        }
        resolve(blob);
      },
      'image/webp',
      quality
    );
  });
}

/**
 * Decodes, crops/resizes, strips EXIF, and compresses a local File into a WebP Blob <= 400 KB.
 */
export async function compressBlogImageToWebp(
  file: File,
  mode: BlogImageUploadMode
): Promise<PreparedBlogWebpImage> {
  const err = validateSourceImageFile(file);
  if (err) {
    throw new Error(err);
  }

  const img = await loadImageElementFromFile(file);
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;
  if (!srcWidth || !srcHeight) {
    throw new Error("Dimensions de l'image invalides.");
  }

  const crop = computeBlogImageCropAndTarget(srcWidth, srcHeight, mode);
  const canvas = document.createElement('canvas');
  canvas.width = crop.dw;
  canvas.height = crop.dh;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Contexte Canvas 2D indisponible pour la compression WebP.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    img,
    crop.sx,
    crop.sy,
    crop.sw,
    crop.sh,
    0,
    0,
    crop.dw,
    crop.dh
  );

  const qualities = [0.8, 0.72, 0.64, 0.54, 0.45];
  let bestBlob: Blob | null = null;
  let usedQuality = 0.8;

  for (const q of qualities) {
    const blob = await canvasToWebpBlob(canvas, q);
    if (blob.type !== 'image/webp') {
      throw new Error(
        'Votre navigateur ne prend pas en charge l’encodage WebP via Canvas.'
      );
    }
    bestBlob = blob;
    usedQuality = q;
    if (blob.size <= MAX_UPLOADED_WEBP_BYTES) {
      break;
    }
  }

  if (!bestBlob) {
    throw new Error('Échec de la génération du fichier WebP.');
  }
  if (bestBlob.size > MAX_UPLOADED_WEBP_BYTES) {
    throw new Error(
      `L'image compressée dépasse toujours 400 Ko (${Math.round(bestBlob.size / 1024)} Ko). Utilisez une photo plus légère.`
    );
  }

  return {
    blob: bestBlob,
    width: crop.dw,
    height: crop.dh,
    sizeBytes: bestBlob.size,
    quality: usedQuality,
  };
}

/**
 * Compresses and uploads a blog photo to `POST /api/admin/blog/upload`.
 */
export async function uploadBlogPhotoFile(params: {
  file: File;
  alt: string;
  mode: BlogImageUploadMode;
}): Promise<UploadedBlogMediaResult> {
  const cleanAlt = (params.alt || '').trim();
  if (cleanAlt.length < 3) {
    throw new Error(
      'Le texte alternatif (alt) est obligatoire (au moins 3 caractères) avant le téléversement.'
    );
  }

  const prepared = await compressBlogImageToWebp(params.file, params.mode);
  const formData = new FormData();
  formData.append('file', prepared.blob, `blog-${params.mode}.webp`);
  formData.append('alt', cleanAlt);

  const res = await fetch('/api/admin/blog/upload', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
    },
    body: formData,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(
      data.message || "Impossible de téléverser l'image sur le serveur."
    );
  }

  return {
    id: String(data.id),
    src: String(data.src),
    width: Number(data.width) || prepared.width,
    height: Number(data.height) || prepared.height,
    sizeBytes: Number(data.sizeBytes) || prepared.sizeBytes,
    alt: String(data.alt || cleanAlt),
  };
}
