# «Внучок — всегда рядом» — production image.
#
# Build:  docker build -t vnuchok .
#         (if Docker Hub rate-limits you: --build-arg NODE_IMAGE=mirror.gcr.io/library/node:22-alpine)
# Run:    see README-DEPLOY.md (STORAGE_BACKEND=postgres + DATABASE_URL, or a persistent volume for JSON).
#
# Reproducible: dependencies are installed with `npm ci` from package-lock.json (no --force,
# no --legacy-peer-deps). No user data is baked into the image (data/ is in .dockerignore).
#
# Behind a TLS-inspecting proxy (corporate network), pass its CA as an optional build secret:
#   docker build --secret id=npm_ca,src=/path/to/proxy-ca.crt --build-arg HTTPS_PROXY=… .
# The secret is used only while installing packages and is not stored in the image.

ARG NODE_IMAGE=node:22-alpine

# ---------- build stage: install everything and build the web client ----------
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=npm_ca,required=false \
    if [ -s /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi; \
    npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# ---------- runtime stage: production dependencies + built client + server sources ----------
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=npm_ca,required=false \
    if [ -s /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi; \
    npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY server.ts ./
COPY server ./server
COPY src ./src
COPY public ./public
COPY scripts ./scripts
# Default JSON data directory — TEMPORARY inside a container. With NODE_ENV=production the server refuses
# to use it unless VNUCHOK_ALLOW_EPHEMERAL_STORAGE=1; production uses PostgreSQL or a mounted VNUCHOK_DATA_DIR.
RUN mkdir -p /app/data && chown node:node /app/data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" >/dev/null || exit 1
# Node handles SIGTERM itself (graceful shutdown in server.ts); no npm wrapper in between.
CMD ["node", "server.ts"]
