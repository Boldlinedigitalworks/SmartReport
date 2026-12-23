import test from 'node:test';
import assert from 'node:assert/strict';
import { detectInstallPlatform } from './usePWAInstall';

test('detectInstallPlatform identifies iOS, Android, and desktop accurately', () => {
  assert.equal(
    detectInstallPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15'),
    'ios'
  );
  assert.equal(
    detectInstallPlatform('Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) Safari/604.1'),
    'ios'
  );
  assert.equal(
    detectInstallPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/126.0.0.0 Mobile Safari/537.36'),
    'android'
  );
  assert.equal(
    detectInstallPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36'),
    'desktop'
  );
});
