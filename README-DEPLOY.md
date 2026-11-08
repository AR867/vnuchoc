# Цифровой помощник «Внучок» — Инструкция по запуску и публикации на своём хостинге

В этом архиве находятся **исходный код проекта**, **серверная часть (`server.ts`)**, **готовая продакшен-сборка (`dist/`)** и **конфигурации для хостинга (`Dockerfile`, `deploy/Caddyfile`, `deploy/nginx-vnuchok.conf`, `deploy/vnuchok.service`)**.

---

## Быстрый запуск на сервере (VPS: Timeweb Cloud, Reg.ru, Selectel, Beget)

### Вариант 1: Запуск через Node.js 22+
1. Распакуйте архив на сервер в папку `/var/www/vnuchok`:
   ```bash
   mkdir -p /var/www/vnuchok
   unzip vnuchok-project.zip -d /var/www/vnuchok
   cd /var/www/vnuchok
   ```
2. Создайте файл `.env` на основе `.env.example` и укажите ваш ключ Gemini API и домен:
   ```bash
   cp .env.example .env
   nano .env
   ```
   Пример `.env`:
   ```env
   GEMINI_API_KEY="ВАШ_КЛЮЧ_GEMINI_API"
   PRIMARY_DOMAIN="moj-vnuchok.ru"
   APP_URL="https://moj-vnuchok.ru"
   SESSION_SECRET="замените-на-случайную-строку-длиной-32-символа"
   NODE_ENV="production"
   PORT=3000
   ```
3. Установите зависимости, соберите фронтенд и запустите сервер:
   ```bash
   npm install
   npm run build
   npm start
   ```

### Вариант 2: Запуск через Docker
```bash
docker build -t vnuchok-app .
docker run -d --name vnuchok --restart always -p 3000:3000 --env-file .env vnuchok-app
```

---

## Подключение домена и бесплатного HTTPS-сертификата

- **Через Caddy (автоматический HTTPS):** скопируйте `deploy/Caddyfile` в `/etc/caddy/Caddyfile`, замените домен на свой и выполните `sudo systemctl reload caddy`.
- **Через Nginx + Certbot:** скопируйте `deploy/nginx-vnuchok.conf` в `/etc/nginx/sites-available/vnuchok`, замените домен на свой и выполните `sudo certbot --nginx -d ваш-домен.ru -d www.ваш-домен.ru`.
