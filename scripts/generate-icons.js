import sharp from 'sharp';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, '..', 'public');

async function generate() {
  const iconSvg = fs.readFileSync(path.join(publicDir, 'icon.svg'));
  const maskableSvg = fs.readFileSync(path.join(publicDir, 'icon-maskable.svg'));

  console.log('Generating PWA icons with sharp...');

  // 192x192 any
  await sharp(iconSvg)
    .resize(192, 192)
    .png()
    .toFile(path.join(publicDir, 'pwa-192x192.png'));
  console.log('✓ Created pwa-192x192.png');

  // 512x512 any
  await sharp(iconSvg)
    .resize(512, 512)
    .png()
    .toFile(path.join(publicDir, 'pwa-512x512.png'));
  console.log('✓ Created pwa-512x512.png');

  // 512x512 maskable
  await sharp(maskableSvg)
    .resize(512, 512)
    .png()
    .toFile(path.join(publicDir, 'pwa-maskable-512x512.png'));
  console.log('✓ Created pwa-maskable-512x512.png');

  // 180x180 apple touch icon
  await sharp(iconSvg)
    .resize(180, 180)
    .png()
    .toFile(path.join(publicDir, 'apple-touch-icon.png'));
  console.log('✓ Created apple-touch-icon.png');

  // 64x64 favicon
  await sharp(iconSvg)
    .resize(64, 64)
    .png()
    .toFile(path.join(publicDir, 'favicon-64.png'));
  console.log('✓ Created favicon-64.png');

  // 1024x500 Google Play Store Feature Graphic
  const featureSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 500" width="1024" height="500">
    <defs>
      <linearGradient id="featBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#0D9488" />
        <stop offset="50%" stop-color="#0284C7" />
        <stop offset="100%" stop-color="#0F172A" />
      </linearGradient>
    </defs>
    <rect width="1024" height="500" fill="url(#featBg)" />
    <circle cx="880" cy="100" r="180" fill="#38BDF8" opacity="0.12" />
    <circle cx="140" cy="420" r="220" fill="#2DD4BF" opacity="0.12" />
    <g transform="translate(80, 90)">
      <rect x="0" y="0" width="320" height="320" rx="72" fill="#FFFFFF" opacity="0.14" />
      <rect x="30" y="55" width="260" height="210" rx="52" fill="#F8FAFC" />
      <rect x="55" y="85" width="210" height="120" rx="34" fill="#0F172A" />
      <circle cx="118" cy="142" r="22" fill="#38BDF8" />
      <circle cx="125" cy="135" r="7" fill="#FFFFFF" />
      <circle cx="202" cy="142" r="22" fill="#38BDF8" />
      <circle cx="209" cy="135" r="7" fill="#FFFFFF" />
      <path d="M 128 176 Q 160 198 192 176" fill="none" stroke="#38BDF8" stroke-width="8" stroke-linecap="round" />
      <circle cx="160" cy="30" r="14" fill="#38BDF8" />
    </g>
    <text x="450" y="195" font-family="sans-serif" font-size="68" font-weight="900" fill="#FFFFFF">Внучок</text>
    <text x="450" y="260" font-family="sans-serif" font-size="32" font-weight="700" fill="#99F6E4">Цифровой помощник для старших</text>
    <text x="450" y="325" font-family="sans-serif" font-size="24" font-weight="600" fill="#E2E8F0">• Пошаговые инструкции по Госуслугам и банкам</text>
    <text x="450" y="365" font-family="sans-serif" font-size="24" font-weight="600" fill="#E2E8F0">• Защита от телефонных мошенников и ИИ Винни</text>
    <text x="450" y="405" font-family="sans-serif" font-size="24" font-weight="600" fill="#E2E8F0">• Крупный шрифт, работа без интернета, 112 и 122</text>
  </svg>`);

  await sharp(featureSvg)
    .resize(1024, 500)
    .png()
    .toFile(path.join(publicDir, 'play-store-feature-1024x500.png'));
  console.log('✓ Created play-store-feature-1024x500.png');

  // 512x512 Google Play Store Icon (opaque RGB)
  await sharp(maskableSvg)
    .resize(512, 512)
    .flatten({ background: '#0F172A' })
    .png({ compressionLevel: 9 })
    .toFile(path.join(publicDir, 'play-store-icon-512x512.png'));
  console.log('✓ Created play-store-icon-512x512.png (512x512 for Google Play Console)');

  // 1024x1024 Apple App Store Icon (must be opaque RGB with NO alpha channel)
  await sharp(maskableSvg)
    .resize(1024, 1024)
    .flatten({ background: '#0F172A' })
    .png({ compressionLevel: 9 })
    .toFile(path.join(publicDir, 'app-store-icon-1024x1024.png'));
  console.log('✓ Created app-store-icon-1024x1024.png (1024x1024 opaque RGB for App Store Connect)');

  // 1080x1920 Mobile Store Screenshot (form_factor: narrow)
  const mobileScreenshotSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1920" width="1080" height="1920">
    <rect width="1080" height="1920" fill="#FDFBF7" />
    <rect x="0" y="0" width="1080" height="420" fill="#0D9488" />
    <text x="540" y="160" text-anchor="middle" font-family="sans-serif" font-size="72" font-weight="900" fill="#FFFFFF">Внучок</text>
    <text x="540" y="245" text-anchor="middle" font-family="sans-serif" font-size="38" font-weight="700" fill="#CCFBF1">Цифровой помощник для старших</text>
    <text x="540" y="330" text-anchor="middle" font-family="sans-serif" font-size="30" font-weight="600" fill="#E2E8F0">Крупный шрифт • Озвучка голосом • Защита 2FA</text>
    <rect x="70" y="480" width="940" height="280" rx="44" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="4" />
    <text x="130" y="585" font-family="sans-serif" font-size="46" font-weight="800" fill="#0F172A">Спросить помощника Винни</text>
    <text x="130" y="660" font-family="sans-serif" font-size="32" font-weight="500" fill="#475569">Объяснит любой скриншот и подскажет, куда нажать</text>
    <rect x="70" y="810" width="940" height="280" rx="44" fill="#FFF1F2" stroke="#FECDD3" stroke-width="4" />
    <text x="130" y="915" font-family="sans-serif" font-size="46" font-weight="800" fill="#9F1239">Защита от мошенников и 2FA</text>
    <text x="130" y="990" font-family="sans-serif" font-size="32" font-weight="500" fill="#881337">Проверка подозрительных звонков и СМС</text>
    <rect x="70" y="1140" width="940" height="280" rx="44" fill="#F0FDF4" stroke="#BBF7D0" stroke-width="4" />
    <text x="130" y="1245" font-family="sans-serif" font-size="46" font-weight="800" fill="#065F46">Дневник здоровья и лекарств</text>
    <text x="130" y="1320" font-family="sans-serif" font-size="32" font-weight="500" fill="#047857">Запись давления, пульса и график по дням</text>
    <rect x="70" y="1470" width="940" height="280" rx="44" fill="#EFF6FF" stroke="#BFDBFE" stroke-width="4" />
    <text x="130" y="1575" font-family="sans-serif" font-size="46" font-weight="800" fill="#1E40AF">Госуслуги, ЖКХ и Сбербанк</text>
    <text x="130" y="1650" font-family="sans-serif" font-size="32" font-weight="500" fill="#1D4ED8">Пошаговые инструкции простыми словами</text>
  </svg>`);

  await sharp(mobileScreenshotSvg)
    .resize(1080, 1920)
    .png()
    .toFile(path.join(publicDir, 'screenshot-mobile-1.png'));
  console.log('✓ Created screenshot-mobile-1.png (1080x1920)');

  // 1920x1080 Tablet / Desktop Store Screenshot (form_factor: wide)
  const wideScreenshotSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" width="1920" height="1080">
    <rect width="1920" height="1080" fill="#0F172A" />
    <rect x="80" y="80" width="1760" height="920" rx="56" fill="#FDFBF7" />
    <rect x="80" y="80" width="1760" height="220" rx="56" fill="#0D9488" />
    <text x="160" y="210" font-family="sans-serif" font-size="68" font-weight="900" fill="#FFFFFF">Внучок — цифровой сервис для старших</text>
    <rect x="160" y="360" width="760" height="250" rx="36" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="4" />
    <text x="210" y="460" font-family="sans-serif" font-size="44" font-weight="800" fill="#0F172A">Помощник Винни</text>
    <text x="210" y="530" font-family="sans-serif" font-size="30" fill="#475569">Чат крупным шрифтом, голосовой ввод и разбор фото</text>
    <rect x="1000" y="360" width="760" height="250" rx="36" fill="#FFF1F2" stroke="#FECDD3" stroke-width="4" />
    <text x="1050" y="460" font-family="sans-serif" font-size="44" font-weight="800" fill="#9F1239">Защита от обмана + 2FA</text>
    <text x="1050" y="530" font-family="sans-serif" font-size="30" fill="#881337">Двухфакторная аутентификация и проверка звонков</text>
    <rect x="160" y="660" width="760" height="250" rx="36" fill="#F0FDF4" stroke="#BBF7D0" stroke-width="4" />
    <text x="210" y="760" font-family="sans-serif" font-size="44" font-weight="800" fill="#065F46">Дневник здоровья</text>
    <text x="210" y="830" font-family="sans-serif" font-size="30" fill="#047857">График артериального давления и напоминания о лекарствах</text>
    <rect x="1000" y="660" width="760" height="250" rx="36" fill="#EFF6FF" stroke="#BFDBFE" stroke-width="4" />
    <text x="1050" y="760" font-family="sans-serif" font-size="44" font-weight="800" fill="#1E40AF">Пошаговые инструкции</text>
    <text x="1050" y="830" font-family="sans-serif" font-size="30" fill="#1D4ED8">Госуслуги, запись к врачу, банки и работа без интернета</text>
  </svg>`);

  await sharp(wideScreenshotSvg)
    .resize(1920, 1080)
    .png()
    .toFile(path.join(publicDir, 'screenshot-tablet-1.png'));
  console.log('✓ Created screenshot-tablet-1.png (1920x1080)');

  console.log('All icons and store screenshots generated successfully!');
}

generate().catch((err) => {
  console.error('Error generating icons:', err);
  process.exit(1);
});
