# VNOUCHOK_PROJECT_INVENTORY — Инвентаризация проекта «Внучок — всегда рядом 💙»

**Этап 1 — Инвентаризация (без изменения кода)**
Дата: 8 ноября 2026 · Ветка: `ccr-f0064f42-al8tbf` · Базовый коммит: `ee230f4` (совпадает с `main` и `origin/main`)

> Секреты, значения хешей, TOTP-секреты, резервные коды и имена реальных пользователей в этом отчёте **намеренно не приводятся**. Где это важно, указано только «присутствует / отсутствует» и характеристики формата.

---

## 1. Что именно обнаружено

| Вопрос | Ответ | Доказательство |
|---|---|---|
| Где находится проект | `/home/user/vnuchoc` — единственный проект в рабочей области, Git-репозиторий `AR867/vnuchoc` (приватный) | `git status`, `list_repos` → `visibility: private` |
| Сколько версий приложения доступно | **Одна.** Ветка `main` = 2 коммита; других веток на GitHub нет | `git log`: `7164117 Initial commit`, `ee230f4 chore: update documentation media assets`; GitHub: единственная ветка `main` |
| Откуда эта версия | **Это экспорт из Google AI Studio**, загруженный в GitHub 8.11.2026 | первый коммит содержит README «Built with AI Studio»; папка `.aistudio/`; `metadata.json` с `MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API`; `.env.example`: «AI Studio automatically injects this»; `server.ts:540` User-Agent `aistudio-build`; `package.json` → `"name": "react-example"` (шаблон AI Studio) |
| Есть ли отдельная «Claude Code-версия» | **Нет.** Отдельной ветки, папки или архива с другой версией нет | поиск по ФС рядом с проектом, список веток |
| Внутренняя версия | Сам код называет себя «Внучок 10.0 / Декабрьское обновление 2026»; в интерфейсе одновременно встречаются бейджи 6.0, 8.0 и 10.0 | `FEATURE_REGISTRY.md:1`, `HomeView.tsx:301,370`, `Header.tsx:299`, `FamilyCircleView.tsx:574,743`, `OfflineIndicator.tsx:26` |
| Аудит от 8.11.2026 | **В репозитории отсутствует.** Все пункты аудита перепроверены по коду заново (см. `SECURITY_RISK_REGISTER.md`) | поиск по репозиторию |

Важно: коммит `ee230f4` с сообщением «update documentation media assets» на самом деле добавил **весь проект** (265 файлов, +51 066 строк) и удалил исходный README.

---

## 2. Git-состояние и состав репозитория

- Рабочее дерево чистое (`nothing to commit, working tree clean`).
- 264 отслеживаемых файла, ~49,7 тыс. строк текста (без PNG/lock), размер pack ≈ 24,4 МБ.
- **25 МБ из них — скриншоты AI Studio** в `.aistudio/artifacts/brain/.../.tempmediaStorage/` (125 PNG). Это служебные артефакты агента AI Studio, к работе приложения не относятся.
- `.gitignore`: `node_modules/ build/ dist/ coverage/ .DS_Store *.log .env* !.env.example` — **`data/` не исключён**.
- CI отсутствует (нет `.github/`).

### 2.1. Пользовательские данные в Git (критично)

| Файл | Содержимое (только структура) |
|---|---|
| `data/users.json` | **1 учётная запись**, имя не похоже на тестовое; поля: `id, username, passwordHash (scrypt, 128 hex), salt, createdAt, favorites, twoFactorEnabled=true, twoFactorSecret (base32, 16 символов, в открытом виде), twoFactorBackupCodes (4 шт., 6 цифр, в открытом виде)` |
| `data/sessions.json` | пусто `{}` |
| `data/conversations.json` | пусто `[]` |
| `data/feedback.json` | 1 запись (оценка инструкции) |

`Dockerfile` делает `COPY . .`, поэтому этот `data/` попадает в Docker-образ. Подробности и рекомендации — `SECURITY_RISK_REGISTER.md`, SEC-07.

---

## 3. Технологический стек (фактические версии)

`package.json` задаёт диапазоны; лок-файл — только `bun.lock` (нет `package-lock.json`). Версии ниже — фактически установленные из `bun.lock`:

| Пакет | Диапазон в package.json | Установлено |
|---|---|---|
| react / react-dom | ^19.0.1 | 19.3.1 |
| vite | ^8.3.0 | 8.3.4 |
| @vitejs/plugin-react | ^6.1.1 | 6.1.2 |
| tailwindcss / @tailwindcss/vite | ^4.3.3 | 4.3.3 |
| express | ^4.21.2 | 4.22.3 |
| @google/genai | ^2.4.0 | 2.30.0 |
| cookie-parser | ^1.4.7 | 1.4.7 |
| fast-xml-parser | ^5.11.2 | 5.11.2 |
| motion | ^12.23.24 | 12.43.0 |
| lucide-react | ^0.546.0 | 0.546.0 |
| typescript (dev) | ^7.0.2 | 7.0.2 |
| tsx (dev) | ^4.21.0 | 4.23.15 |
| vite-plugin-pwa (dev) | ^2.0.0 | 2.0.0 — **установлен, но не подключён** в `vite.config.ts` |
| esbuild (dev) | ^0.25.0 | 0.25.12 — **конфликтует** с peer-зависимостью vite 8.3.6 |

Прочее: Node 22 (`Dockerfile: node:22-alpine`), запуск `node server.ts` (нативное снятие типов, проверено на Node 22.23), Capacitor-конфиг для iOS/Android (`capacitor.config.json`, `ru.vnuchok.app`), TWA-манифест (`twa-manifest.json`).

Интеграции: Google Gemini (`@google/genai`), Open-Meteo (погода), RSS РИА/ТАСС/РБК (новости), Jitsi Meet (`meet.jit.si`), Web Speech API (голос), Google Fonts.

---

## 4. Архитектура

```
Браузер (React SPA, один бандл)
  ├─ localStorage: токен, «хранилище» хешей паролей, настройки, дневник здоровья, гостевые чаты, уведомления
  └─ fetch /api/*  ──►  server.ts (Express, один файл 2 529 строк)
                          ├─ data/*.json (синхронное чтение/запись всего файла на каждый запрос)
                          ├─ Gemini API (чат, анализ скриншотов) → фолбэк: локальный «мозг Винни»
                          ├─ Open-Meteo (погода, кэш 15 мин)
                          └─ RSS (новости, кэш 8 мин)
```

- Frontend и backend живут в одном пакете; сервер импортирует модули фронтенда (`server.ts:11-32` → `src/utils/*.ts`). Это удобно для общего кода, но смешивает зоны ответственности.
- Маршрутизация SPA — самописная через `?view=` (`src/App.tsx:39-80`), 22 значения `ViewType`.
- **Нет code splitting:** все 20 экранов импортируются статически (`App.tsx:9-31`).

### 4.1. API сервера (`server.ts`)

| Маршрут | Строка | Требует вход | Примечание |
|---|---|---|---|
| `GET /api/health`, `/healthz` | 597 | нет | раскрывает статус ключа Gemini, бюджет ИИ |
| `GET /robots.txt`, `/sitemap.xml` | 610, 624 | нет | |
| `POST /api/feedback`, `GET /api/feedback/stats` | 639, 664 | нет | лимит 15/мин |
| `POST /api/chat` | 671 | **нет** | Gemini + RAG; лимит по IP + дневной бюджет |
| `GET /api/news` | 1002 | нет | RSS + выдуманный фолбэк |
| `POST /api/auth/register` | 1016 | нет | лимит 12/мин; возвращает хеш и соль |
| `POST /api/auth/login` | 1093 | нет | **`clientVaultEntry`, `allowSeamlessRecovery`** |
| `POST /api/auth/2fa/verify-login` | 1204 | tempToken | |
| `POST /api/auth/2fa/setup` / `enable` / `GET info` / `POST disable` | 1259–1381 | да | возвращают текущий TOTP-код |
| `GET /api/auth/me` | 1383 | — | возвращает хеш и соль |
| `POST /api/auth/sync-profile` | 1400 | да | произвольные `settings` без ограничений |
| `POST /api/auth/logout`, `favorites/toggle`, `DELETE /api/auth/account` | 1463–1533 | да | |
| `/api/family/links`, `invite`, `accept`, `links/:id/{permissions,share,respond,revoke}` | 1536–1781 | да | `accept` без лимита |
| `GET /api/weather` | 1822 | нет | Open-Meteo |
| `GET /api/family/video-rooms` | 1906 | **нет** | отдаёт комнаты **всех** пользователей |
| `POST /api/family/video-rooms` | 1911 | **нет** | |
| `GET /api/suggestions`, `/api/feedback-tickets/mine`, `POST /api/suggestions` | 1939–2036 | частично | |
| `POST /api/suggestions/claim-admin` | 2038 | да | статический код, без лимита |
| `PATCH/DELETE /api/suggestions/:id`, `GET /api/admin/status` | 2060–2163 | admin | |
| `POST /api/telemetry/client-error` | 2100 | нет | |
| `/api/chat/conversations` (GET/POST/DELETE) | 2166–2235 | да | |
| `/.well-known/*`, `/privacy`, `/data-deletion` | 2238–2329 | нет | assetlinks — заглушка с нулевым отпечатком |

Маршруты, заявленные в `FEATURE_REGISTRY.md`, но **отсутствующие** в сервере: `PUT /api/user/profile`, `POST /api/scam-check`, `GET /api/family`, `PATCH /api/suggestions/:id/status`.

Middleware телеметрии (`server.ts:1784`) подключён **после** маршрутов auth/family/chat/news, поэтому эти запросы в счётчики админ-панели не попадают.

### 4.2. Хранилище данных

| Файл | Создаётся | Резервная копия при старте |
|---|---|---|
| `data/users.json` | при регистрации | да (`backups/users.json.bak`) |
| `data/sessions.json` | при входе | да |
| `data/conversations.json` | при сохранении чата | да |
| `data/family.json` | при первом приглашении | да |
| `data/suggestions.json` | при первом обращении | да |
| `data/feedback.json` | при первом отзыве | **нет** |
| `data/video_rooms.json` | при первой комнате | **нет** |

- Резервная копия (`server.ts:59-73`) — одна копия на файл, **перезаписывается при каждом запуске**, лежит на том же диске.
- Запись атомарна в пределах одного процесса (tmp + rename), но **нет блокировок между экземплярами**, и каждый экземпляр Cloud Run имеет собственную файловую систему.
- Токены сессий хранятся в `sessions.json` в открытом виде.

### 4.3. Frontend

**Экраны** (`src/components/views/`, строки): ChatView 1836 · HomeView 1461 · InstructionsView 1397 · FamilyCircleView 1364 · ScamProtectionView 1189 · ProfileView 1019 · HealthDiaryView 1018 · FavoritesView 927 · ScenariosView (Академия) 891 · VideoLibraryView 881 · FeedbackCenterView 719 · SettingsView 498 · AuthView 471 · NewsView 370 · SocialSupportView 348 · AdminPlatformStatusView 298 · PhonesView 278 · HistoryView 140 · SvoView 129 · PrivacyView 83 · ContactsView 79.

**Компоненты:** VinniMascot (1975 строк, SVG-персонаж, 194 SVG-примитива), Header (886), HealthDiaryWidget, FavoriteContactsWidget, SmartPersonalDashboard, VinniOnboardingTourModal, UniversalSearchModal, AnimatedSectionIcons, InstructionActionsAndFeedback, VinniMiniWorldModal, EmergencyModal, `pwa/OfflineIndicator`, `pwa/PWAInstallButton`.

**Контексты:** `AuthContext` (вход, избранное), `SettingsContext` (шрифт, контраст, анимации, тема, озвучка; ключ `vnuchok_app_settings_v2`).

**Логика (`src/utils/`):** vinniBrain (локальный «ИИ» на базе знаний, 876), vinniAnimationEngine (1437), vinniEmotions100 (398), ecosystem6 (1371), vnuchok10 (897), scamAnalyzer, healthDiary, favoriteContacts, familyCircle, geminiChat (лимитер бюджета), twoFactor (TOTP), authValidator, sanitizer, searchEngine.

### 4.4. Контент (подсчитано программно)

| Раздел | Количество | Источник |
|---|---|---|
| Инструкции | **130** (уникальные id) | `src/data/instructions/*.ts` (17 файлов) |
| «Видеоуроки» | **42** в 6 категориях — это **слайд-сцены, а не видео** | `src/data/videoLibraryData.ts:9-37` (`VideoSceneSlide`), ссылок на видеохостинги нет |
| Академия | 10 категорий, 10 уроков | `src/data/academyData.ts` |
| Темы о мошенничестве | 13 | `src/data/scamData.ts` |
| Эмоции Винни | 100 в 10 группах | `src/utils/vinniEmotions100.ts` |
| Группы телефонов | 4 | `src/data/phonesData.ts` |

---

## 5. Проверка сборки и тестов (выполнено на копии в scratchpad)

Копия сделана через `git archive` **без** `data/*.json`, рабочее дерево не изменялось.

| Проверка | Результат |
|---|---|
| `npm install` (как в `Dockerfile`) | ❌ **ERESOLVE**: devDependency `esbuild@^0.25` конфликтует с peer-зависимостью `vite@8.3.6`. Значит, `Dockerfile` (`RUN npm install` без лок-файла) **сейчас не соберётся** |
| `bun install --frozen-lockfile` | ✅ 495 пакетов |
| `npm run lint` (`tsc --noEmit`, TS 7.0.2) | ✅ без ошибок |
| `npm test` | ✅ 94 теста, 0 падений — но тестируются только чистые функции из `src/utils/`; **тестов API, сервера и e2e нет** |
| `npm run build` | ✅ за 0,6 с; **один JS-бандл 2 257 КБ (535 КБ gzip)** + CSS 220 КБ |
| Запуск `NODE_ENV=production node server.ts` | ✅ стартует, `/api/health` отвечает |
| Перезапуск сервера с тем же `data/` | ✅ аккаунты, сессии и права администратора сохраняются (на постоянном диске) |
| Мобильная вёрстка (Playwright, iPhone 13, 13 экранов) | ✅ горизонтальной прокрутки нет, ошибок в консоли 0 |

Тестовые файлы без проверяемого модуля (тестируют данные/другие модули): `instructionsLibrary.test.ts`, `pwaValidation.test.ts`, `rules.test.ts`, `vnuchok2.test.ts`. **Пустые файлы:** `src/utils/themeManager.ts`, `src/utils/themeRules.test.ts`.

---

## 6. Расхождения документации и кода

`FEATURE_REGISTRY.md` и `README-DEPLOY.md` ссылаются на отсутствующие файлы:

- `src/data/scenariosData.ts`, `src/data/instructions.ts`, `src/utils/authValidation.test.ts`, `src/utils/instructionsCatalog.test.ts`, `public/manifest.json` (фактически `manifest.webmanifest`), `data/client_errors.json` (сервер его никогда не пишет).
- `deploy/nginx-vnuchok.conf`, `deploy/vnuchok.service` — упомянуты в `README-DEPLOY.md`, в репозитории нет.
- Модель ИИ: в реестре «Gemini 2.5 Flash», в коде `gemini-3.8-flash` → фолбэк `gemini-3.1-flash-lite` (`server.ts:752,764`). Доступность этих моделей не проверялась: ключа Gemini в среде нет.
- Все 15 функций в реестре помечены `IMPLEMENTED`; фактическое состояние — в `GOOGLE_AI_STUDIO_COMPARISON.md`.

Фирменный стиль: интерфейс в сине-голубой гамме, но `theme_color` в `index.html:37`, `manifest.webmanifest` и `capacitor.config.json` — бирюзовый `#0D9488`.

---

## 7. Исходное состояние и точка отката

- **Точка отката кода:** коммит `ee230f4` (= `origin/main`). Все будущие изменения — только в ветке `ccr-f0064f42-al8tbf`; `main` не трогается без вашего разрешения.
- **Резервная копия кода:** GitHub `origin/main` + эта ветка.
- **Резервная копия production-данных: сделать из этой среды нельзя.** У меня нет доступа к развёрнутому сервису (Cloud Run / AI Studio). Её должен снять владелец — см. `VNOUCHOK_MIGRATION_PLAN.md`, этап 0.

## 8. Чего не хватает для полной картины

1. Доступ или выгрузка текущего production-состояния: где именно развёрнут сервис (AI Studio → Cloud Run? свой VPS?), переменные окружения (**только имена**, без значений), число экземпляров, есть ли том для `data/`.
2. Документ аудита от 8.11.2026 — если он должен служить отправной точкой.
3. Если существует другая версия кода (например, более поздняя правка в AI Studio после экспорта или исходники, из которых собран production), её нужно выгрузить в репозиторий. Без этого сравнение «AI Studio ↔ текущая версия» сводится к сравнению кода с его же документацией и скриншотами.
