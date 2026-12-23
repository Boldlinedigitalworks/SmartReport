import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVersionedManifest,
  computeContainedDrawRect,
  computeIconCacheName,
  dataUrlToUint8Array,
  isStalePwaIconCache,
  MASKABLE_ICON_PADDING_RATIO,
  normalizeIconBgColor,
  STANDARD_ICON_PADDING_RATIO,
} from './pwaIcons';

test('computeContainedDrawRect preserves aspect ratio for wide, tall, and square logos', () => {
  const wide = computeContainedDrawRect(1000, 500, 512, STANDARD_ICON_PADDING_RATIO);
  assert.ok(Math.abs(wide.width / wide.height - 2) < 0.001);
  assert.ok(wide.x >= 512 * STANDARD_ICON_PADDING_RATIO - 0.001);
  assert.ok(wide.y > wide.x);

  const tall = computeContainedDrawRect(400, 800, 512, STANDARD_ICON_PADDING_RATIO);
  assert.ok(Math.abs(tall.height / tall.width - 2) < 0.001);
  assert.ok(tall.y >= 512 * STANDARD_ICON_PADDING_RATIO - 0.001);
  assert.ok(tall.x > tall.y);

  const square = computeContainedDrawRect(256, 256, 192, STANDARD_ICON_PADDING_RATIO);
  assert.ok(Math.abs(square.width - square.height) < 0.001);
  assert.ok(Math.abs(square.x - square.y) < 0.001);
});

test('computeContainedDrawRect keeps maskable icon strictly inside Android safe zone', () => {
  const rect = computeContainedDrawRect(1200, 1200, 512, MASKABLE_ICON_PADDING_RATIO);
  const minMargin = Math.min(rect.x, rect.y, 512 - (rect.x + rect.width), 512 - (rect.y + rect.height));
  assert.ok(minMargin >= 512 * 0.14);
  assert.ok(rect.width <= 512 * 0.72);
  assert.ok(rect.height <= 512 * 0.72);
});

test('normalizeIconBgColor allows only approved brand backdrops', () => {
  assert.equal(normalizeIconBgColor('#ffffff'), '#FFFFFF');
  assert.equal(normalizeIconBgColor('#FFFFFF'), '#FFFFFF');
  assert.equal(normalizeIconBgColor('#0f2a44'), '#0F2A44');
  assert.equal(normalizeIconBgColor('#123456'), '#0F2A44');
  assert.equal(normalizeIconBgColor(undefined), '#0F2A44');
});

test('PWA icon cache versioning identifies stale caches accurately', () => {
  assert.equal(computeIconCacheName('abc123def456'), 'smartreport-pwa-icons-abc123def456');
  assert.equal(isStalePwaIconCache('smartreport-pwa-icons-oldhash', 'newhash'), true);
  assert.equal(isStalePwaIconCache('smartreport-pwa-icons-newhash', 'newhash'), false);
  assert.equal(isStalePwaIconCache('google-fonts-cache', 'newhash'), false);
});

test('buildVersionedManifest produces compliant PWA manifest with separated any and maskable icons', () => {
  const manifest = buildVersionedManifest({
    origin: 'https://smartreport.example.com/',
    logoVersion: 'abc123def456',
    backgroundColor: '#0F2A44',
    icon192Src: 'data:image/png;base64,AAA=',
    icon512Src: 'data:image/png;base64,BBB=',
    maskable512Src: 'data:image/png;base64,CCC=',
  });

  assert.equal(manifest.id, 'https://smartreport.example.com/');
  assert.equal(manifest.name, 'SmartReport');
  assert.equal(manifest.short_name, 'SmartReport');
  assert.equal(manifest.start_url, 'https://smartreport.example.com/');
  assert.equal(manifest.scope, 'https://smartreport.example.com/');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.short_name.length <= 12);
  assert.equal(manifest.icons.length, 3);
  assert.deepEqual(
    manifest.icons.map((i) => ({ sizes: i.sizes, purpose: i.purpose, type: i.type })),
    [
      { sizes: '192x192', purpose: 'any', type: 'image/png' },
      { sizes: '512x512', purpose: 'any', type: 'image/png' },
      { sizes: '512x512', purpose: 'maskable', type: 'image/png' },
    ]
  );
});

test('dataUrlToUint8Array decodes base64 PNG payloads cleanly', () => {
  const bytes = dataUrlToUint8Array('data:image/png;base64,SGVsbG8=');
  assert.equal(new TextDecoder().decode(bytes), 'Hello');
});
