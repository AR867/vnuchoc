/**
 * Writes docs/vinni3d/EMOTION_MAPPING.md: for each of the 100 emotions of the registry, what the 3D character does.
 * Generated from the code (not typed by hand), so it cannot drift:  node --experimental-strip-types scripts/vinni3d-emotion-table.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VINNI_EMOTION_REGISTRY } from '../src/utils/vinniEmotions100.ts';
import { expressionFor, settledChannels } from '../src/features/vinni3d/VinniEmotionController.ts';
import { FRAME_KEYS, FRAME_LIMITS, REST_FRAME } from '../src/features/vinni3d/VinniAnimationTypes.ts';

const norm = (k: (typeof FRAME_KEYS)[number]) => {
  const l = FRAME_LIMITS[k] ?? [-3, 3];
  return l[1] - l[0];
};
const vec = (code: number) => {
  const c = settledChannels(expressionFor(VINNI_EMOTION_REGISTRY[code - 1]));
  return FRAME_KEYS.map((k) => (((c[k] as number | undefined) ?? REST_FRAME[k]) - REST_FRAME[k]) / norm(k));
};
const V = VINNI_EMOTION_REGISTRY.map((e) => vec(e.code));
const nearest = V.map((v, i) => {
  let best = Infinity;
  V.forEach((w, j) => {
    if (i !== j) best = Math.min(best, Math.sqrt(v.reduce((s, x, k) => s + (x - w[k]) ** 2, 0)));
  });
  return best;
});

const rows = VINNI_EMOTION_REGISTRY.map((e, i) => {
  const look = expressionFor(e);
  const arm = `${(look.body.armLiftL ?? 0).toFixed(2)} / ${(look.body.armLiftR ?? 0).toFixed(2)}`;
  return `| ${e.code} | ${e.nameRu} | ${e.baseState} | ${e.eyeVariant} | ${e.mouthVariant} | ${e.motionPattern} | ${look.gesture ?? '—'} | ${look.effects[0].kind} ${e.particleSymbol} | ${arm} | ${(look.body.headTilt ?? 0).toFixed(2)} | ${(look.body.glow ?? 0).toFixed(2)} | ${e.priority}/${e.cooldownMs} | ${nearest[i].toFixed(2)} |`;
});
const sorted = [...nearest].sort((a, b) => a - b);
const md = `# Vinni 3D · соответствие 100 эмоций реестра и 3D-персонажа

Файл создаётся скриптом \`scripts/vinni3d-emotion-table.ts\` из живого реестра (\`src/utils/vinniEmotions100.ts\`) и кода
\`VinniEmotionController.ts\`; вручную его править не нужно.

**Как эмоция реестра становится движением 3D-модели**

| Поле реестра | Что делает на модели |
|---|---|
| \`eyeVariant\` (15) | веки, брови, взгляд, прищур, щёки, румянец (\`EYE_RECIPES\`) |
| \`mouthVariant\` (12) | форма рта через блендшейпы: улыбка, смех, «О», зевок, усмешка… (\`MOUTH_RECIPES\`) |
| \`baseState\` (23) | поза корпуса, рук, кистей, ног, головы (\`BASE_RECIPES\`); жест при старте: wave/greeting → «машет», celebration → «празднует», dance → «танцует» |
| \`motionPattern\` (10) | характер движения, пока эмоция держится (\`MOTION_PATTERNS\`) |
| \`headTiltDeg\`, \`bodyFloatPx\`, \`leftArmAngleDeg\`, \`rightArmAngleDeg\` | свои небольшие смещения записи (наклон головы, высота, подъём рук) |
| \`particleSymbol\` (75 символов) | вид эффекта: сердца, искры, голограмма, кольцо, щит, предупреждение, конфетти, «zzz»… (\`SYMBOL_EFFECT\`) |
| \`auraColor\`, \`chestGlowColor\` | оттенок эффектов |
| \`group\` | яркость свечения, румянец, запасной эффект |
| \`priority\`, \`cooldownMs\` | приоритет, перезарядка, очередь (\`EmotionController\`) |

Столбец «ближайшая» — расстояние до самой похожей из остальных 99 эмоций (по ~70 каналам позы, в долях диапазона канала).
Минимум по всем сотне: **${sorted[0].toFixed(3)}**, медиана: **${sorted[50].toFixed(3)}**. Тест требует ≥ 0,05 для каждой пары.

| № | Эмоция | baseState | Глаза | Рот | Движение | Жест | Эффект | Руки L / R | Наклон головы | Свечение | Приоритет/кулдаун | Ближайшая |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
${rows.join('\n')}
`;
fs.writeFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'vinni3d', 'EMOTION_MAPPING.md'), md);
console.log(`written; closest pair distance ${sorted[0].toFixed(3)}, median ${sorted[50].toFixed(3)}`);
