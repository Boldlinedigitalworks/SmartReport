import { zipSync, strToU8 } from 'fflate';
import { sha256Hex } from './security';

export const DEFAULT_PWA_THEME_COLOR = '#0F2A44';
export const DEFAULT_PWA_BG_COLOR = '#0F2A44';
export const PWA_ICON_CACHE_PREFIX = 'smartreport-pwa-icons-';
export const STANDARD_ICON_PADDING_RATIO = 0.08;
export const MASKABLE_ICON_PADDING_RATIO = 0.16;
export const APPLE_TOUCH_PADDING_RATIO = 0.12;
export const FAVICON_PADDING_RATIO = 0.06;

export type IconBgColor = '#0F2A44' | '#FFFFFF';

export interface DrawRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GeneratedPwaIconPack {
  version: string;
  bgColor: IconBgColor;
  favicon16DataUrl?: string;
  favicon32DataUrl?: string;
  favicon64DataUrl: string;
  appleTouch180DataUrl: string;
  icon192DataUrl: string;
  icon512DataUrl: string;
  maskable512DataUrl: string;
}

export interface ManifestIconEntry {
  src: string;
  sizes: string;
  type: 'image/png';
  purpose: 'any' | 'maskable';
}

export interface WebAppManifestPayload {
  id: string;
  name: string;
  short_name: string;
  description: string;
  theme_color: string;
  background_color: string;
  display: 'standalone';
  orientation: 'portrait-primary';
  start_url: string;
  scope: string;
  icons: ManifestIconEntry[];
}

export function normalizeIconBgColor(color?: string): IconBgColor {
  if (color && color.trim().toUpperCase() === '#FFFFFF') {
    return '#FFFFFF';
  }
  return '#0F2A44';
}

/**
 * Computes a centered draw rectangle that preserves the logo's natural aspect ratio
 * inside a square icon canvas with safe-zone padding on every edge.
 */
export function computeContainedDrawRect(
  srcWidth: number,
  srcHeight: number,
  canvasSize: number,
  paddingRatio: number
): DrawRect {
  const safeSrcW = Math.max(1, srcWidth);
  const safeSrcH = Math.max(1, srcHeight);
  const safePad = Math.max(0, Math.min(0.35, paddingRatio));
  const innerSize = canvasSize * (1 - safePad * 2);
  const scale = Math.min(innerSize / safeSrcW, innerSize / safeSrcH);
  const width = safeSrcW * scale;
  const height = safeSrcH * scale;
  return {
    x: (canvasSize - width) / 2,
    y: (canvasSize - height) / 2,
    width,
    height,
  };
}

export function computeIconCacheName(version: string): string {
  const cleaned = version.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'v1';
  return `${PWA_ICON_CACHE_PREFIX}${cleaned}`;
}

export function isStalePwaIconCache(cacheName: string, currentVersion: string): boolean {
  if (!cacheName.startsWith(PWA_ICON_CACHE_PREFIX)) return false;
  return cacheName !== computeIconCacheName(currentVersion);
}

export function buildVersionedManifest(params: {
  origin?: string;
  logoVersion?: string;
  themeColor?: string;
  backgroundColor?: string;
  icon192Src: string;
  icon512Src: string;
  maskable512Src: string;
}): WebAppManifestPayload {
  const base = params.origin ? params.origin.replace(/\/+$/, '') : '';
  const rootUrl = base ? `${base}/` : '/';
  const versionSuffix = params.logoVersion ? ` (v${params.logoVersion.slice(0, 12)})` : '';
  void versionSuffix;

  return {
    id: rootUrl,
    name: 'SmartReport',
    short_name: 'SmartReport',
    description:
      'Official school academic management platform for assessments, automatic result processing, approvals, and printable student report cards.',
    theme_color: params.themeColor || DEFAULT_PWA_THEME_COLOR,
    background_color: params.backgroundColor || DEFAULT_PWA_BG_COLOR,
    display: 'standalone',
    orientation: 'portrait-primary',
    start_url: rootUrl,
    scope: rootUrl,
    icons: [
      {
        src: params.icon192Src,
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: params.icon512Src,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: params.maskable512Src,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}

export function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Invalid image data URL.');
  }
  const base64 = dataUrl.slice(commaIdx + 1);
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function computeLogoVersionToken(
  logoDataUrl: string,
  bgColor: IconBgColor
): Promise<string> {
  const digest = await sha256Hex(`${bgColor}|${logoDataUrl}`);
  return digest.slice(0, 12);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode System Owner logo for icon generation.'));
    img.src = src;
  });
}

function renderPaddedPngDataUrl(
  img: HTMLImageElement,
  canvasSize: number,
  paddingRatio: number,
  backgroundColor: string | null
): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvasSize;
  canvas.height = canvasSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas is unavailable for generating PWA icons.');
  }

  ctx.clearRect(0, 0, canvasSize, canvasSize);
  if (backgroundColor) {
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, canvasSize, canvasSize);
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const rect = computeContainedDrawRect(
    img.naturalWidth || img.width || canvasSize,
    img.naturalHeight || img.height || canvasSize,
    canvasSize,
    paddingRatio
  );
  ctx.drawImage(img, rect.x, rect.y, rect.width, rect.height);
  return canvas.toDataURL('image/png');
}

/**
 * Generates every required SmartReport application icon size strictly from the
 * exact uploaded System Owner logo data URL (preserving aspect ratio and safe zones).
 */
export async function generatePwaIconPackFromDataUrl(
  logoDataUrl: string,
  options?: { bgColor?: string; version?: string }
): Promise<GeneratedPwaIconPack> {
  const bgColor = normalizeIconBgColor(options?.bgColor);
  const [img, version] = await Promise.all([
    loadImage(logoDataUrl),
    options?.version ? Promise.resolve(options.version) : computeLogoVersionToken(logoDataUrl, bgColor),
  ]);

  const favicon16DataUrl = renderPaddedPngDataUrl(img, 16, FAVICON_PADDING_RATIO, null);
  const favicon32DataUrl = renderPaddedPngDataUrl(img, 32, FAVICON_PADDING_RATIO, null);
  const favicon64DataUrl = renderPaddedPngDataUrl(img, 64, FAVICON_PADDING_RATIO, null);
  const appleTouch180DataUrl = renderPaddedPngDataUrl(
    img,
    180,
    APPLE_TOUCH_PADDING_RATIO,
    bgColor
  );
  const icon192DataUrl = renderPaddedPngDataUrl(
    img,
    192,
    STANDARD_ICON_PADDING_RATIO,
    bgColor
  );
  const icon512DataUrl = renderPaddedPngDataUrl(
    img,
    512,
    STANDARD_ICON_PADDING_RATIO,
    bgColor
  );
  const maskable512DataUrl = renderPaddedPngDataUrl(
    img,
    512,
    MASKABLE_ICON_PADDING_RATIO,
    bgColor
  );

  return {
    version,
    bgColor,
    favicon16DataUrl,
    favicon32DataUrl,
    favicon64DataUrl,
    appleTouch180DataUrl,
    icon192DataUrl,
    icon512DataUrl,
    maskable512DataUrl,
  };
}

/**
 * Bundles the generated PNG icon assets and static manifest into a downloadable ZIP
 * so the System Owner can optionally copy them into `public/` before a Cloudflare deploy.
 */
export function downloadPwaIconZip(pack: GeneratedPwaIconPack): void {
  const versionParam = `?v=${encodeURIComponent(pack.version)}`;
  const staticManifest = buildVersionedManifest({
    logoVersion: pack.version,
    themeColor: DEFAULT_PWA_THEME_COLOR,
    backgroundColor: pack.bgColor,
    icon192Src: `/pwa-192x192.png${versionParam}`,
    icon512Src: `/pwa-512x512.png${versionParam}`,
    maskable512Src: `/pwa-maskable-512x512.png${versionParam}`,
  });

  const readme = [
    `SmartReport Official PWA Icon Pack (version ${pack.version})`,
    `Backdrop Color: ${pack.bgColor}`,
    '',
    'Files included:',
    '- pwa-192x192.png          (192x192 PNG, purpose: any, 8% padding)',
    '- pwa-512x512.png          (512x512 PNG, purpose: any, 8% padding)',
    '- pwa-maskable-512x512.png (512x512 PNG, purpose: maskable, 16% safe-zone padding)',
    '- apple-touch-icon.png     (180x180 PNG, opaque backdrop, 12% padding)',
    '- favicon-16x16.png        (16x16 PNG browser favicon)',
    '- favicon-32x32.png        (32x32 PNG browser favicon)',
    '- favicon-64x64.png        (64x64 PNG browser favicon)',
    '- site.webmanifest         (reference versioned manifest)',
    '',
    'To bake these into your static Cloudflare deployment (required for Android Chrome favicon/icon):',
    '1. Extract the PNG files into your repository `public/` folder (replacing the old PNGs).',
    '2. Replace or delete the old placeholder `public/icon.svg` and `public/favicon.ico` if they still show the old logo.',
    '3. Commit/push to GitHub and verify the Cloudflare build finishes with green status.',
    '',
    'Note: Already-installed Android/Desktop/iOS apps may keep their cached icon',
    'until the browser/OS refreshes installation metadata or the app is reinstalled.',
  ].join('\n');

  const zipped = zipSync({
    'pwa-192x192.png': dataUrlToUint8Array(pack.icon192DataUrl),
    'pwa-512x512.png': dataUrlToUint8Array(pack.icon512DataUrl),
    'pwa-maskable-512x512.png': dataUrlToUint8Array(pack.maskable512DataUrl),
    'apple-touch-icon.png': dataUrlToUint8Array(pack.appleTouch180DataUrl),
    'favicon-16x16.png': dataUrlToUint8Array(pack.favicon16DataUrl || pack.favicon64DataUrl),
    'favicon-32x32.png': dataUrlToUint8Array(pack.favicon32DataUrl || pack.favicon64DataUrl),
    'favicon-64x64.png': dataUrlToUint8Array(pack.favicon64DataUrl),
    'site.webmanifest': strToU8(JSON.stringify(staticManifest, null, 2)),
    'README.txt': strToU8(readme),
  });

  const arrayBuffer = new ArrayBuffer(zipped.byteLength);
  new Uint8Array(arrayBuffer).set(zipped);
  const blob = new Blob([arrayBuffer], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `smartreport-pwa-icons-${pack.version}.zip`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
