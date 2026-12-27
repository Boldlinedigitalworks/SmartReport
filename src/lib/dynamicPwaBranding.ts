import {
  buildVersionedManifest,
  computeIconCacheName,
  computeLogoVersionToken,
  DEFAULT_PWA_THEME_COLOR,
  generatePwaIconPackFromDataUrl,
  isStalePwaIconCache,
  normalizeIconBgColor,
  PWA_ICON_CACHE_PREFIX,
  type GeneratedPwaIconPack,
} from '../utils/pwaIcons';
import { isSafeDataImageUrl } from '../utils/security';

const CACHE_ENTRY_PATH = '/__smartreport-pwa-icon-pack.json';
const DYNAMIC_LINK_ATTR = 'data-sr-dynamic-icon';

let activeManifestBlobUrl: string | null = null;
let lastAppliedVersion: string | null = null;
let memoryPackCache: GeneratedPwaIconPack | null = null;
let activeSystemLogoDataUrl: string | undefined;

export function getActiveSystemLogoDataUrl(): string | undefined {
  return activeSystemLogoDataUrl;
}

async function pruneStaleIconCaches(currentVersion: string | null): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((name) =>
          currentVersion
            ? isStalePwaIconCache(name, currentVersion)
            : name.startsWith(PWA_ICON_CACHE_PREFIX)
        )
        .map((name) => caches.delete(name))
    );
  } catch {
    // Ignore Cache Storage errors in restricted browsing contexts
  }
}

async function readCachedIconPack(version: string): Promise<GeneratedPwaIconPack | null> {
  if (memoryPackCache?.version === version) return memoryPackCache;
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(computeIconCacheName(version));
    const response = await cache.match(CACHE_ENTRY_PATH);
    if (!response) return null;
    const data = (await response.json()) as GeneratedPwaIconPack;
    if (
      data &&
      data.version === version &&
      isSafeDataImageUrl(data.icon192DataUrl) &&
      isSafeDataImageUrl(data.icon512DataUrl) &&
      isSafeDataImageUrl(data.maskable512DataUrl) &&
      isSafeDataImageUrl(data.appleTouch180DataUrl) &&
      isSafeDataImageUrl(data.favicon64DataUrl)
    ) {
      memoryPackCache = data;
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

async function writeCachedIconPack(pack: GeneratedPwaIconPack): Promise<void> {
  memoryPackCache = pack;
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(computeIconCacheName(pack.version));
    await cache.put(
      CACHE_ENTRY_PATH,
      new Response(JSON.stringify(pack), {
        headers: { 'Content-Type': 'application/json' },
      })
    );
  } catch {
    // Ignore Cache Storage quota errors
  }
}

function setIconLink(
  rel: string,
  href: string,
  options?: { sizes?: string; type?: string }
): void {
  const selector = options?.sizes
    ? `link[rel="${rel}"][sizes="${options.sizes}"]`
    : `link[rel="${rel}"]:not([sizes])`;
  let link = document.head.querySelector<HTMLLinkElement>(selector);
  if (!link) {
    link = document.createElement('link');
    link.rel = rel;
    if (options?.sizes) link.setAttribute('sizes', options.sizes);
    document.head.appendChild(link);
  }
  if (!link.dataset.staticHref) {
    link.dataset.staticHref = link.getAttribute('href') || '';
  }
  if (options?.type) {
    if (!link.dataset.staticType) {
      link.dataset.staticType = link.getAttribute('type') || '';
    }
    link.type = options.type;
  }
  link.setAttribute(DYNAMIC_LINK_ATTR, 'true');
  link.href = href;
}

function restoreStaticHeadLinks(): void {
  if (activeManifestBlobUrl) {
    URL.revokeObjectURL(activeManifestBlobUrl);
    activeManifestBlobUrl = null;
  }

  document.head
    .querySelectorAll<HTMLLinkElement>(`link[${DYNAMIC_LINK_ATTR}="true"]`)
    .forEach((link) => {
      const staticHref = link.dataset.staticHref;
      if (staticHref) {
        link.href = staticHref;
        if (link.dataset.staticType !== undefined) {
          if (link.dataset.staticType) {
            link.type = link.dataset.staticType;
          } else {
            link.removeAttribute('type');
          }
        }
        link.removeAttribute(DYNAMIC_LINK_ATTR);
      } else {
        link.remove();
      }
    });

  const manifestLink = document.head.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (manifestLink?.dataset.staticHref) {
    manifestLink.href = manifestLink.dataset.staticHref;
  }
}

function applyManifestBlob(pack: GeneratedPwaIconPack): void {
  const manifest = buildVersionedManifest({
    origin: window.location.origin,
    logoVersion: pack.version,
    themeColor: DEFAULT_PWA_THEME_COLOR,
    backgroundColor: pack.bgColor,
    icon192Src: pack.icon192DataUrl,
    icon512Src: pack.icon512DataUrl,
    maskable512Src: pack.maskable512DataUrl,
  });

  const blob = new Blob([JSON.stringify(manifest)], {
    type: 'application/manifest+json;charset=utf-8',
  });
  const nextUrl = URL.createObjectURL(blob);

  let manifestLink = document.head.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (!manifestLink) {
    manifestLink = document.createElement('link');
    manifestLink.rel = 'manifest';
    manifestLink.dataset.staticHref = '/manifest.webmanifest';
    document.head.appendChild(manifestLink);
  } else if (!manifestLink.dataset.staticHref) {
    manifestLink.dataset.staticHref = manifestLink.getAttribute('href') || '/manifest.webmanifest';
  }

  const prevUrl = activeManifestBlobUrl;
  activeManifestBlobUrl = nextUrl;
  manifestLink.href = nextUrl;
  manifestLink.setAttribute(DYNAMIC_LINK_ATTR, 'true');

  if (prevUrl && prevUrl !== nextUrl) {
    URL.revokeObjectURL(prevUrl);
  }
}

/**
 * Applies the System Owner's official uploaded logo to the browser favicon,
 * apple-touch-icon, and dynamic PWA manifest (including 192x192, 512x512, and
 * padded maskable 512x512 PNG icons). Never uses school-specific logos.
 */
export async function applyDynamicPwaBranding(params: {
  systemLogoDataUrl?: string;
  systemLogoVersion?: string;
  systemLogoBgColor?: string;
}): Promise<GeneratedPwaIconPack | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }

  const logo = params.systemLogoDataUrl;
  if (!logo || !isSafeDataImageUrl(logo)) {
    activeSystemLogoDataUrl = undefined;
    lastAppliedVersion = null;
    memoryPackCache = null;
    restoreStaticHeadLinks();
    await pruneStaleIconCaches(null);
    return null;
  }
  activeSystemLogoDataUrl = logo;

  const bgColor = normalizeIconBgColor(params.systemLogoBgColor);
  const version =
    params.systemLogoVersion?.trim() || (await computeLogoVersionToken(logo, bgColor));

  if (lastAppliedVersion === version && memoryPackCache?.version === version) {
    return memoryPackCache;
  }

  let pack = await readCachedIconPack(version);
  if (!pack) {
    pack = await generatePwaIconPackFromDataUrl(logo, { bgColor, version });
    await writeCachedIconPack(pack);
  }
  await pruneStaleIconCaches(version);

  // Remove/override the static SVG icon link so browsers pick the crisp System Owner PNG
  document.head
    .querySelectorAll<HTMLLinkElement>('link[rel="icon"][type="image/svg+xml"]')
    .forEach((svgLink) => {
      if (!svgLink.dataset.staticHref) {
        svgLink.dataset.staticHref = svgLink.getAttribute('href') || '/icon.svg';
      }
      if (!svgLink.dataset.staticType) {
        svgLink.dataset.staticType = svgLink.getAttribute('type') || 'image/svg+xml';
      }
      svgLink.type = 'image/png';
      svgLink.href = pack.favicon64DataUrl;
      svgLink.setAttribute(DYNAMIC_LINK_ATTR, 'true');
    });

  const fav16 =
    pack.favicon16DataUrl && isSafeDataImageUrl(pack.favicon16DataUrl)
      ? pack.favicon16DataUrl
      : pack.favicon64DataUrl;
  const fav32 =
    pack.favicon32DataUrl && isSafeDataImageUrl(pack.favicon32DataUrl)
      ? pack.favicon32DataUrl
      : pack.favicon64DataUrl;

  setIconLink('icon', fav16, { sizes: '16x16', type: 'image/png' });
  setIconLink('icon', fav32, { sizes: '32x32', type: 'image/png' });
  setIconLink('icon', pack.favicon64DataUrl, { sizes: '64x64', type: 'image/png' });
  setIconLink('icon', pack.icon192DataUrl, { sizes: '192x192', type: 'image/png' });
  setIconLink('icon', pack.icon512DataUrl, { sizes: '512x512', type: 'image/png' });
  setIconLink('icon', pack.favicon64DataUrl, { type: 'image/png' });
  setIconLink('shortcut icon', fav32, { type: 'image/png' });
  setIconLink('alternate icon', pack.favicon64DataUrl, { type: 'image/png' });
  setIconLink('apple-touch-icon', pack.appleTouch180DataUrl, {
    sizes: '180x180',
    type: 'image/png',
  });
  setIconLink('apple-touch-icon', pack.appleTouch180DataUrl, { type: 'image/png' });

  // Android Chrome requires an HTTPS manifest URL for native WebAPK minting and `beforeinstallprompt`.
  // Swapping to a blob: manifest on Android can make native one-tap install disappear.
  const isAndroid =
    typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent || '');
  if (!isAndroid) {
    applyManifestBlob(pack);
  }

  // Sync theme-color meta tag for splash/title bar
  let themeMeta = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!themeMeta) {
    themeMeta = document.createElement('meta');
    themeMeta.name = 'theme-color';
    document.head.appendChild(themeMeta);
  }
  themeMeta.content = DEFAULT_PWA_THEME_COLOR;

  lastAppliedVersion = version;
  return pack;
}
