# Цифровой помощник «Внучок» — запуск и развёртывание

Подробности хранения данных, миграции и резервного копирования — в `P1_STORAGE_MIGRATION_REPORT.md`.

> ⚠️ Данные пользователей нельзя хранить во временной файловой системе контейнера (Cloud Run и
> `docker run` без тома теряют её при перезапуске). Используйте PostgreSQL (`STORAGE_BACKEND=postgres`)
> или постоянный том (`VNUCHOK_DATA_DIR`).
>
> **В production (`NODE_ENV=production`) сервер не запустится**, если не задан `STORAGE_BACKEND`, если
> для `json` не задан `VNUCHOK_DATA_DIR`, или если одновременно заданы `STORAGE_BACKEND=json` и
> `DATABASE_URL`. Работать на временном хранилище можно только осознанно:
> `VNUCHOK_ALLOW_EPHEMERAL_STORAGE=1` (данные пропадут при перезапуске; только для демонстраций).
>
> *Обновление существующего VPS с JSON-файлами в `./data`:* добавьте
> `STORAGE_BACKEND=json` и `VNUCHOK_DATA_DIR=/абсолютный/путь/к/data` — имеющиеся данные принимаются
> автоматически.

---

## 1. Обязательные переменные окружения

```env
NODE_ENV=production
SESSION_SECRET="<openssl rand -hex 32>"     # стабильный: от него зависят токены восстановления аккаунтов
ADMIN_USER_IDS="usr_…"                       # id владельца (или сильный ADMIN_SECRET_CODE)
GEMINI_API_KEY="…"
```

Полный список — в `.env.example`. Значений по умолчанию для секретов нет.

## 2. Вариант А (рекомендуется): PostgreSQL / Supabase

1. Создайте отдельную роль для приложения (не используйте ключ `service_role`):
   ```sql
   CREATE ROLE vnuchok_app LOGIN PASSWORD '<сильный пароль>';
   GRANT CREATE ON DATABASE postgres TO vnuchok_app;
   ```
2. Переменные:
   ```env
   STORAGE_BACKEND=postgres
   DATABASE_URL="postgres://vnuchok_app:<пароль>@db.<project>.supabase.co:5432/postgres"
   DATABASE_SSL=verify-full
   DATABASE_SSL_CA="/run/secrets/supabase-ca.crt"   # CA из панели Supabase → Database → SSL
   VNUCHOK_DB_SCHEMA=vnuchok
   ```
   Для Supabase используйте прямое подключение или **session pooler** (порт 5432).
3. Создайте схему (один раз и после каждого обновления с новыми миграциями):
   ```bash
   npm run db:migrate
   npm run db:status      # ok: true
   ```
   Таблицы создаются в схеме `vnuchok` (её не публикует Supabase Data API), для ролей `anon` и
   `authenticated` доступ отозван, Row Level Security включён.
4. Перенос существующих JSON-данных — раздел 5.

## 3. Вариант Б: JSON-файлы на постоянном томе (один сервер)

```bash
docker volume create vnuchok-data
docker run --rm -v vnuchok-data:/data alpine chown 1000:1000 /data
# первый запуск на новом томе — с VNUCHOK_DATA_DIR_INIT=1, затем без него
docker run -d --name vnuchok --restart always -p 3000:3000 --env-file .env \
  -e STORAGE_BACKEND=json -e VNUCHOK_DATA_DIR=/data -v vnuchok-data:/data vnuchok-app
```
Если том не подключился, сервер **не запустится** (а не начнёт работать с пустым хранилищем).

## 4. Сборка и запуск в Docker

```bash
docker build -t vnuchok-app .
# если Docker Hub ограничивает скачивание:
#   --build-arg NODE_IMAGE=mirror.gcr.io/library/node:22-alpine
docker run -d --name vnuchok --restart always -p 3000:3000 --env-file .env vnuchok-app
```
- Зависимости ставятся `npm ci` по `package-lock.json`.
- Контейнер работает от пользователя `node`, проверка здоровья — `GET /api/health`
  (503, если хранилище недоступно).
- `docker stop` завершает работу корректно (SIGTERM → дождаться запросов → закрыть пул БД).

Без Docker: `npm ci && npm run build && npm start` (Node.js ≥ 22.18).

## 5. Перенос данных из JSON в PostgreSQL

```bash
npm run migrate:json -- --source /путь/к/копии/data --dry-run --report dry-run.json   # проверка, ничего не пишет
npm run migrate:json -- --source /путь/к/копии/data --report migration.json            # перенос
```
- Исходные файлы только читаются. Повторный запуск безопасен (одинаковые записи пропускаются).
- Существующие записи никогда не перезаписываются; конфликты и повреждённые записи попадают в
  таблицу `vnuchok.migration_quarantine` для ручной проверки.
- Если копий данных несколько (несколько серверов), запустите перенос для каждой.

## 6. Резервные копии

```env
BACKUP_ENCRYPTION_KEY="<openssl rand -hex 32>"   # храните копию ключа ОТДЕЛЬНО от копий
BACKUP_TARGET=s3                                  # или dir (отдельный диск)
BACKUP_S3_ENDPOINT=https://<project>.supabase.co/storage/v1/s3
BACKUP_S3_REGION=<регион проекта>
BACKUP_S3_BUCKET=vnuchok-backups                  # приватный бакет
BACKUP_S3_ACCESS_KEY_ID=…
BACKUP_S3_SECRET_ACCESS_KEY=…
```
```bash
npm run backup                       # создать, перечитать и проверить копию, удалить старые
npm run backup -- list
npm run backup -- verify <имя>
npm run backup -- test-restore <имя> # восстановление во временную схему и сравнение
npm run backup -- restore <имя> --confirm-restore-into-empty-store
```
Расписание: Cloud Run job + Cloud Scheduler (ежедневно `npm run backup`) или `BACKUP_INTERVAL_HOURS`
на одиночном сервере (плановая копия не делается, если свежая уже есть — перезапуски экземпляров не
плодят копии). Ежемесячно выполняйте `test-restore`.

**Защита хороших копий.** Каждая новая копия сравнивается с последней *проверенной* хорошей. Если данные
резко сократились (исчезли все аккаунты, их стало меньше половины и т. п.), копия получает имя
`vnuchok-suspect-…`, команда `npm run backup` завершается с кодом **4**, в админ-панели копирование
помечается как проблемное. Подозрительные копии **не вытесняют** хорошие (хорошие хранятся по
`BACKUP_RETENTION_COUNT`, подозрительные — отдельно, `BACKUP_SUSPECT_RETENTION_COUNT`). Хорошая копия
удаляется только после того, как новая хорошая записана, перечитана и проверена. Если сокращение данных
осознанное (например, массовое удаление аккаунтов), выполните `npm run backup -- --accept-drop`.

**Удалённые аккаунты не возвращаются.** Рядом с копиями ведётся журнал удалений
(`vnuchok-deletions-….vndl`): только добавляемые объекты, в них хеши идентификаторов, всё зашифровано и
аутентифицировано ключом копий. Каждая копия дописывает в журнал новые удаления (это страховка поверх
журнала приложения, см. ниже). При
`test-restore` и `restore` журнал применяется: аккаунты, удалённые после снятия копии, и всё, что им
принадлежало (диалоги, семейные связи, комнаты, дневник), вырезаются из восстанавливаемых данных, а их
«надгробия» переносятся в базу. Обход — только явным флагом `--skip-deletion-ledger`.
*Ограничение:* удаление, сделанное после последней копии, попадает в журнал со следующей копией —
после удаления аккаунта и перед аварией желательно выполнить `npm run backup`. Бакет для копий и журнала
стоит сделать неизменяемым (версионирование / Object Lock).

### Журнал удалений (обязателен в production)

Копия журнала при резервном копировании (выше) — страховка, но она догоняет удаление только со следующей
копией. Поэтому приложение ведёт **собственный журнал, который пишется ДО удаления** (решение D-08,
«fail closed»):

```env
DELETION_LEDGER_KEY="<openssl rand -hex 32>"      # ДРУГОЙ ключ, не BACKUP_ENCRYPTION_KEY; копию — отдельно от журнала
DELETION_LEDGER_TARGET=dir                        # или s3
DELETION_LEDGER_DIR=/mnt/vnuchok-ledger           # отдельный диск/том: не каталог данных и не BACKUP_DIR
# для s3: DELETION_LEDGER_S3_ENDPOINT / _REGION / _BUCKET / _ACCESS_KEY_ID / _SECRET_ACCESS_KEY,
#         DELETION_LEDGER_S3_PREFIX=vnuchok-deletion-ledger/   (не должен пересекаться с префиксом копий)
```

* **Порядок.** «Удалить аккаунт» и «Отозвать согласие» сначала записывают событие в журнал и читают его
  обратно, и только потом трогают базу. Если журнал недоступен — ответ 503, **ничего не удалено**, человеку
  говорят попробовать позже. Сбой между журналом и базой не страшен: сверка (при каждом запуске и раз в
  `DELETION_RECONCILE_MINUTES`) завершает начатое. Повтор безопасен.
* **Запуск.** Production **не запускается без журнала**, с повреждённым/чужим объектом в нём, с половинчатой
  настройкой и с ключом, совпадающим с ключом копий. Только осознанно и ненадолго:
  `VNUCHOK_ALLOW_NO_DELETION_LEDGER=1` (в логе громкое предупреждение).
* **Предел безопасности.** Если по журналу ждёт удаления больше `DELETION_RECONCILE_MAX` (20) аккаунтов —
  сервер ничего не удаляет сам и в production не запускается: вероятно, база восстановлена без журнала.
  Разберитесь и выполните `npm run deletion-journal -- reconcile --max=N --confirm`.
* **Восстановление.** `npm run backup -- restore …` применяет журнал (и удаления, и отзывы согласия: согласие и
  дневник вырезаются, сам аккаунт остаётся). Без настроенного журнала `restore` отказывается, пока не добавлен
  флаг `--no-deletion-journal`. Повреждённый или чужой объект журнала останавливает восстановление.
* **Проверка.** `npm run deletion-journal -- status` — объекты, число удалённых аккаунтов и отозванных согласий
  (только числа, без имён и идентификаторов).
* **Хранение.** В журнале хеши идентификаторов, тип события и время — без имён и данных. Объекты только
  добавляются; для S3 включите версионирование / Object Lock. Потеря ключа журнала = журнал не прочитать
  (восстановление откажет, пока вы не примете решение осознанно) — храните копию ключа отдельно.

**Повторная миграция JSON** (`migrate:json`) не возвращает удалённые аккаунты: надгробия в целевой базе и
в самом экспорте учитываются, данные удалённых людей пропускаются и не попадают в карантин.

## 7. HTTPS и домен

- **Caddy:** `deploy/Caddyfile` → `/etc/caddy/Caddyfile`, замените домен, `sudo systemctl reload caddy`.
- **Nginx + Certbot:** настройте прокси на `localhost:3000` и выполните
  `sudo certbot --nginx -d ваш-домен.ru -d www.ваш-домен.ru`.
