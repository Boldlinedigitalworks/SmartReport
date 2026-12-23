export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateSecureToken(bytes = 24): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function sanitizeId(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 64);
}

export function makeUniqueId(prefix: string): string {
  const rand = new Uint8Array(6);
  crypto.getRandomValues(rand);
  const suffix = Array.from(rand)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${prefix}_${Date.now().toString(36)}_${suffix}`;
}

export function isSafeDataImageUrl(url: string | undefined): boolean {
  if (!url) return false;
  return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(url);
}

export const MAX_IMAGE_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB raw file upload limit
export const MAX_FIRESTORE_IMAGE_DATAURL_CHARS = 480_000; // safely below Firestore 1 MiB document limit

export function validateImageUpload(
  file: File,
  maxBytes = MAX_IMAGE_UPLOAD_BYTES
): { valid: boolean; error?: string } {
  const allowed = ['image/png', 'image/jpeg', 'image/webp'];
  if (!allowed.includes(file.type)) {
    return { valid: false, error: 'Only PNG, JPEG, or WebP image files are permitted.' };
  }
  if (file.size > maxBytes) {
    const label = maxBytes >= 1024 * 1024
      ? `${(maxBytes / (1024 * 1024)).toFixed(maxBytes % (1024 * 1024) === 0 ? 0 : 1)} MB`
      : `${Math.round(maxBytes / 1024)} KB`;
    return {
      valid: false,
      error: `Image exceeds the maximum file size (${label}). Please upload a smaller PNG, JPEG, or WebP image.`,
    };
  }
  return { valid: true };
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image file.'));
    img.src = src;
  });
}

/**
 * Accepts a validated PNG/JPEG/WebP file (up to 2 MB) and returns a safe base64 data URL
 * compressed to fit well inside a Firestore Spark document (no Blaze/Storage required).
 * Small files that already fit under targetChars are preserved verbatim so crisp logos stay sharp.
 */
export async function compressImageFileToDataUrl(
  file: File,
  options?: {
    maxDimension?: number;
    targetChars?: number;
    preserveTransparency?: boolean;
  }
): Promise<{ dataUrl: string; compressed: boolean; originalBytes: number; outputBytes: number }> {
  const originalDataUrl = await readFileAsDataUrl(file);
  const targetChars = options?.targetChars ?? MAX_FIRESTORE_IMAGE_DATAURL_CHARS;
  const maxDimension = options?.maxDimension ?? 640;

  if (originalDataUrl.length <= targetChars && file.size <= 350 * 1024) {
    return {
      dataUrl: originalDataUrl,
      compressed: false,
      originalBytes: file.size,
      outputBytes: Math.round((originalDataUrl.length * 3) / 4),
    };
  }

  const img = await loadImageElement(originalDataUrl);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    if (originalDataUrl.length <= 650_000) {
      return {
        dataUrl: originalDataUrl,
        compressed: false,
        originalBytes: file.size,
        outputBytes: Math.round((originalDataUrl.length * 3) / 4),
      };
    }
    throw new Error('Browser canvas is unavailable to optimize this large image. Please upload an image under 350 KB.');
  }

  const preserveTransparency =
    options?.preserveTransparency ?? (file.type === 'image/png' || file.type === 'image/webp');
  const mimeCandidates = preserveTransparency
    ? ['image/webp', 'image/png', 'image/jpeg']
    : ['image/webp', 'image/jpeg'];
  const dimensions = [maxDimension, Math.min(maxDimension, 512), 400, 320, 240];
  const qualities = [0.88, 0.78, 0.68, 0.56];

  let bestUrl = '';
  for (const dim of dimensions) {
    const scale = Math.min(1, dim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    canvas.width = width;
    canvas.height = height;

    for (const mime of mimeCandidates) {
      ctx.clearRect(0, 0, width, height);
      if (mime === 'image/jpeg') {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
      }
      ctx.drawImage(img, 0, 0, width, height);

      if (mime === 'image/png') {
        const candidate = canvas.toDataURL('image/png');
        if (!bestUrl || candidate.length < bestUrl.length) bestUrl = candidate;
        if (candidate.length <= targetChars && /^data:image\/(png|jpeg|webp);base64,/.test(candidate)) {
          return {
            dataUrl: candidate,
            compressed: true,
            originalBytes: file.size,
            outputBytes: Math.round((candidate.length * 3) / 4),
          };
        }
      } else {
        for (const q of qualities) {
          const candidate = canvas.toDataURL(mime, q);
          if (!/^data:image\/(png|jpeg|webp);base64,/.test(candidate)) continue;
          if (!bestUrl || candidate.length < bestUrl.length) bestUrl = candidate;
          if (candidate.length <= targetChars) {
            return {
              dataUrl: candidate,
              compressed: true,
              originalBytes: file.size,
              outputBytes: Math.round((candidate.length * 3) / 4),
            };
          }
        }
      }
    }
  }

  if (bestUrl && bestUrl.length <= 650_000) {
    return {
      dataUrl: bestUrl,
      compressed: true,
      originalBytes: file.size,
      outputBytes: Math.round((bestUrl.length * 3) / 4),
    };
  }
  throw new Error('Image could not be optimized under the storage limit. Please try a simpler PNG, JPEG, or WebP file.');
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
