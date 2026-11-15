# Vinni 3D Experience (декабрь 2026) · обзор

Новое поколение Винни: объёмный маленький голубой робот-помощник — настоящая GLB-модель со скелетом, мимикой через
блендшейпы и костные веки, движок анимации (16 режимов, 100 эмоций реестра), мягкие эффекты, интерактивность,
настройки, служебная студия, адаптивное качество и запасной плоский Винни. **Ничего не удалено:** реестр 100 эмоций,
2D-Винни, старые экраны, тесты и данные на месте; старый `Vinnie3D` теперь тонкая обёртка над новым.

Отчёты по фазам: `01_PHASE_A_AUDIT.md` · `02_PHASE_BC_MODEL_AND_RIG.md` · `03_PHASE_DE_ANIMATION_ENGINE_AND_EMOTIONS.md` ·
`04_PHASE_FG_EFFECTS_AND_INTERACTION.md` · `05_PHASE_HI_INTEGRATION_PERFORMANCE_STUDIO.md` · `06_PHASE_J_TESTING_AND_FINAL_REPORT.md`.
Контракт модели и что нужно от художника — `ASSET_REQUIREMENTS.md`. Соответствие 100 эмоций — `EMOTION_MAPPING.md`.

## Что где лежит

```
public/models/vinni.glb, vinni-lite.glb        модель (high / medium+low), скелет 45 костей, 11 мешей, блендшейпы
scripts/build-vinni-glb.ts                     детерминированный генератор модели (--check сверяет файлы)
scripts/vinni3d-emotion-table.ts               генератор EMOTION_MAPPING.md из живого реестра
src/features/vinni3d/
  rigContract.ts                               имена костей / мешей / морфов, бюджеты (контракт с художником)
  VinniModel.ts · VinniRigDriver.ts            загрузка и проверка рига · кадр → кости и морфы
  VinniScene.ts                                three.js: рендерер, свет, камера, тень, потеря контекста, освобождение
  VinniAnimationTypes.ts · VinniAnimationRegistry.ts   кадр (~70 каналов) · 16 режимов
  VinniAnimationController.ts                  слои: режим → эмоция → жесты → микро-жизнь → взгляд; демпфирование
  VinniGestureController.ts · VinniEmotionController.ts   приоритет / кулдаун / очередь / отмена; 100 эмоций реестра → 3D
  VinniFacialController.ts · VinniFidget.ts    моргание, взгляд, перенос веса, подёргивание антенны
  VinniEffectSystem.ts · VinniEffectRenderer.ts   эффекты: логика и бюджеты · three.js
  VinniInteractionController.ts · VinniUiEvents.ts · pointAt.ts   наведение, тап, перетаскивание · события интерфейса
  VinniPerformanceManager.ts                   уровни качества, адаптивное понижение, ограничение кадров
  VinniRuntime.ts                              цикл кадров, указатель, диагностика (лениво загружаемый чанк с three)
  Vinni3D.tsx · VinniFallback.tsx · Vinni3D.css · VinniSectionAvatar.tsx · Vinni3DSettingsPanel.tsx
  studio/VinniStudio.tsx · studioTools.ts · studioAccess.ts
src/vinnie3d/Vinnie3D.tsx                      совместимая обёртка (те же props и data-vinnie-*)
tests/vinni3d/*.test.ts · tests/e2e/vinni3d-experience.e2e.test.ts
```

## Как пользоваться

```tsx
<Vinni3D size="md" mode="listening" />                    // один из 16 режимов
<Vinni3D size="xs" framing="bust" emotion={22} />         // эмоция реестра (1…100), пока задана
<Vinni3D mood="thinking" reaction={{ type: 'greeting', nonce }} listenToBus onActivate={…} />   // прежний API
vinnieBus.emitUi({ type: 'congratulate' });               // события интерфейса (всем смонтированным Винни с listenToBus)
pointVinniAt(buttonElement);                              // «посмотри и покажи на это»
```

События: `point`, `welcome`, `congratulate`, `login-success`, `login-error`, `support`, `warning`, `orient`, `listening`,
`speaking`, `audio-level`, `emotion`, `mode` (`VinniUiEvents.ts`). Каждое — реальная реакция движка; ошибка входа и
поддержка всегда «доброе лицо».

## Настройки (Настройки → «3D-Винни»)

| Ключ | Что делает |
|---|---|
| `vinni3d` | 3D-Винни вкл/выкл (выкл — плоский) |
| `vinniLite` | «Лёгкий Винни» = плоская картинка |
| `vinniQuality` | авто / высокое / среднее / низкое |
| `vinniEffects` | эффекты вкл/выкл |
| `vinniReduceParticles` | жёсткий предел частиц 35 % и меньшая эмиссия |
| `vinniReduceMovement` | позы без движения (только для Винни) |
| `vinniWelcomeAnimation` | появление из света при первом запуске |
| уже существовали: `reduceMotion`, `vinniInteractive`, `vinniIntensity`/`vinniAutoAnimations`, режим «Мне удобно»/упрощённый | учитываются движком |

## Уровни качества

| Уровень | Кому по умолчанию | Модель | Кадры (занят / покой) | DPR | Частиц / колец / эффектов / купол |
|---|---|---|---|---|---|
| high | ≥ 5 ядер, память > 2 ГБ | `vinni.glb`, стекло/клеар-коут + окружение | 45 / 30 | 2 | 120 / 3 / 6 / есть |
| medium | ≤ 4 ядер | `vinni-lite.glb`, стандартные материалы | 30 / 24 | 1,5 | 60 / 2 / 5 / есть |
| low | память ≤ 2 ГБ | `vinni-lite.glb` | 24 / 20 | 1 | 20 / 1 / 3 / нет |
| fallback | нет WebGL, экономия трафика, память ≤ 1 ГБ, 3D выключен, «Лёгкий Винни», слишком медленно | прежний 2D-Винни | — | — | — |

Если кадры идут медленнее 1/1,6 от целевой частоты два окна подряд (90 кадров), уровень понижается на ступень (до плоского
Винни) и больше не повышается в этом сеансе.

## Доступность (задание, §14)

* 3D не блокирует экран, чтение и кнопки: холст декоративный (`aria-hidden`), у обёртки есть имя; ничего не берёт фокус
  клавиатуры, кроме необязательной кнопки; вертикальная прокрутка всегда у браузера (`touch-action: pan-y`), захватывается
  только горизонтальный жест.
* Звука нет (никакого автозвука). Вспышек нет: пульсации ≤ 1,5 Гц, скорость изменения света ограничена программно.
* `prefers-reduced-motion`, «Уменьшение движения», «меньше движения Винни»: нет цикла кадров, неподвижные позы, эффекты —
  только мягкий свет. Режим «Мне удобно»: спокойнее движение (0,7) и меньше частиц.
* Обязательного взаимодействия с 3D нет: все действия приложения доступны без касаний Винни.

## Vinni 3D Studio

`?view=vinni_studio` — только администратор (и сборка в режиме разработки); обычному человеку не показана и отказывает
вежливо. Все режимы и жесты, 100 эмоций по группам реестра (с подробностями записи), эффекты, ползунки движения /
скорости / свечения / силы эффектов, качество, запасной вариант, «Без движения», проверка переходов (прогон настоящего
движка и отчёт о наибольшем шаге за кадр), диагностика: уровень, цикл, кадры/с, режим, жест, очереди, эффекты, частицы,
draw calls, треугольники, геометрии, текстуры, сведения о модели.

## Проверка

```
node --experimental-strip-types scripts/build-vinni-glb.ts --check          # модель = генератору
node --experimental-strip-types --test tests/vinni3d/*.test.ts               # 111 тестов логики, модели и рига
node --experimental-strip-types --test --test-concurrency=1 tests/e2e/vinni3d-experience.e2e.test.ts tests/e2e/vinnie3d.e2e.test.ts
```

## Честные ограничения

См. раздел в `06_PHASE_J_TESTING_AND_FINAL_REPORT.md` (модель — техническая база, не работа художника; нет реальной
синхронизации речи и уровня микрофона; проверено на программном WebGL, не на реальном Android; не использованы R3F/Drei и WebGPU).
