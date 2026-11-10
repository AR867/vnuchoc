import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.join(__dirname, '..', '..');

test('PWA manifest exists and is valid JSON', () => {
  const manifestPath = path.join(projectRoot, 'public', 'manifest.webmanifest');
  assert.ok(fs.existsSync(manifestPath), 'manifest.webmanifest must exist in public folder');

  const content = fs.readFileSync(manifestPath, 'utf-8');
  const manifest = JSON.parse(content);

  assert.equal(manifest.id, '/');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.name.includes('Внучок'), 'Name should include Внучок');
  assert.equal(manifest.short_name, 'Внучок');
  assert.ok(manifest.short_name.length <= 12, 'short_name must be 12 chars or fewer for mobile home screen');
  assert.equal(manifest.theme_color, '#0D9488');
  assert.equal(manifest.background_color, '#F8FAFC');
});

test('PWA manifest contains required icon dimensions and maskable icon', () => {
  const manifestPath = path.join(projectRoot, 'public', 'manifest.webmanifest');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));

  const icons = manifest.icons as Array<{ src: string; sizes: string; type: string; purpose?: string }>;
  assert.ok(Array.isArray(icons) && icons.length >= 3, 'Must have at least 3 icon definitions');

  const has192 = icons.some((i) => i.sizes === '192x192' && i.purpose === 'any');
  const has512 = icons.some((i) => i.sizes === '512x512' && i.purpose === 'any');
  const hasMaskable = icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable');

  assert.ok(has192, 'Must include 192x192 any icon');
  assert.ok(has512, 'Must include 512x512 any icon');
  assert.ok(hasMaskable, 'Must include 512x512 maskable icon');

  // Verify the referenced icon files actually exist on disk in public/
  for (const icon of icons) {
    const relativeSrc = icon.src.replace(/^\//, '');
    const iconFilePath = path.join(projectRoot, 'public', relativeSrc);
    assert.ok(fs.existsSync(iconFilePath), `Icon file ${relativeSrc} must exist on disk`);
  }
});

test('HTML head includes PWA meta tags, manifest link and apple touch icon', () => {
  const indexPath = path.join(projectRoot, 'index.html');
  const html = fs.readFileSync(indexPath, 'utf-8');

  assert.ok(html.includes('rel="manifest"'), 'HTML must include rel="manifest"');
  assert.ok(html.includes('name="theme-color"'), 'HTML must include theme-color meta tag');
  assert.ok(html.includes('rel="apple-touch-icon"'), 'HTML must include apple-touch-icon for iOS');
  assert.ok(html.includes('apple-mobile-web-app-capable'), 'HTML must include apple-mobile-web-app-capable');
});

test('Google Play Store TWA, Capacitor, AssetLinks and Feature Graphic are configured', () => {
  const twaPath = path.join(projectRoot, 'android', 'twa-manifest.template.json');
  const capPath = path.join(projectRoot, 'capacitor.config.json');
  const assetLinksPath = path.join(projectRoot, 'public', '.well-known', 'assetlinks.json');
  const featureGraphicPath = path.join(projectRoot, 'public', 'play-store-feature-1024x500.png');

  assert.ok(fs.existsSync(twaPath), 'android/twa-manifest.template.json must exist (scripts/android-twa.ts turns it into twa-manifest.json for a real host)');
  assert.ok(fs.existsSync(capPath), 'capacitor.config.json must exist for Capacitor Android build');
  assert.ok(fs.existsSync(assetLinksPath), 'assetlinks.json must exist in public/.well-known/');
  assert.ok(fs.existsSync(featureGraphicPath), 'play-store-feature-1024x500.png must exist in public/');

  const twa = JSON.parse(fs.readFileSync(twaPath, 'utf-8'));
  assert.equal(twa.packageId, 'ru.vnuchok.app');
  assert.equal(twa.launcherName, 'Внучок');

  const cap = JSON.parse(fs.readFileSync(capPath, 'utf-8'));
  assert.equal(cap.appId, 'ru.vnuchok.app');
  assert.equal(cap.webDir, 'dist');
  assert.ok(cap.ios && cap.android, 'Capacitor config must include both ios and android store settings');
});

test('Apple App Store Connect 1024x1024 icon, AASA file, and no public ZIP archive exist', () => {
  const appStoreIconPath = path.join(projectRoot, 'public', 'app-store-icon-1024x1024.png');
  const aasaPath = path.join(projectRoot, 'public', '.well-known', 'apple-app-site-association');
  const publicZipPath = path.join(projectRoot, 'public', 'vnuchok-project.zip');

  assert.ok(fs.existsSync(appStoreIconPath), 'app-store-icon-1024x1024.png must exist for Apple App Store Connect');
  assert.ok(fs.existsSync(aasaPath), 'apple-app-site-association must exist in public/.well-known/');
  assert.equal(fs.existsSync(publicZipPath), false, 'vnuchok-project.zip must NOT exist in public/ so other users cannot download it');

  const aasa = JSON.parse(fs.readFileSync(aasaPath, 'utf-8'));
  assert.ok(aasa.applinks && Array.isArray(aasa.applinks.details), 'AASA must include applinks details');

  // Verify Google Play 512x512 icon, 1080p screenshots, and website SEO files
  assert.ok(fs.existsSync(path.join(projectRoot, 'public', 'play-store-icon-512x512.png')), 'play-store-icon-512x512.png must exist');
  assert.ok(fs.existsSync(path.join(projectRoot, 'public', 'screenshot-mobile-1.png')), 'screenshot-mobile-1.png must exist');
  assert.ok(fs.existsSync(path.join(projectRoot, 'public', 'screenshot-tablet-1.png')), 'screenshot-tablet-1.png must exist');
  assert.ok(fs.existsSync(path.join(projectRoot, 'public', 'robots.txt')), 'robots.txt must exist');
  assert.ok(fs.existsSync(path.join(projectRoot, 'public', 'sitemap.xml')), 'sitemap.xml must exist');
  assert.ok(fs.existsSync(path.join(projectRoot, 'public', '.well-known', 'security.txt')), 'security.txt must exist');
});

function collectFilesRecursively(dir: string, exts: string[]): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursively(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

test('Client-side source code and dist bundle do not expose GEMINI_API_KEY, SESSION_SECRET, or @google/genai', () => {
  const srcFiles = collectFilesRecursively(path.join(projectRoot, 'src'), ['.ts', '.tsx']).filter(
    (f) => !f.endsWith('.test.ts')
  );
  for (const file of srcFiles) {
    const content = fs.readFileSync(file, 'utf-8');
    assert.ok(!content.includes('@google/genai'), `Client file ${file} must not import @google/genai`);
    assert.ok(!content.includes('GEMINI_API_KEY'), `Client file ${file} must not reference GEMINI_API_KEY`);
    assert.ok(!content.includes('SESSION_SECRET'), `Client file ${file} must not reference SESSION_SECRET`);
  }

  const distFiles = collectFilesRecursively(path.join(projectRoot, 'dist'), ['.js', '.html']);
  for (const file of distFiles) {
    const content = fs.readFileSync(file, 'utf-8');
    assert.ok(!content.includes('GEMINI_API_KEY'), `Built asset ${file} must not contain GEMINI_API_KEY`);
    assert.ok(!content.includes('SESSION_SECRET'), `Built asset ${file} must not contain SESSION_SECRET`);
    assert.ok(
      !content.includes('vnuchok-session-secret-key'),
      `Built asset ${file} must not contain server session secret`
    );
  }
});


