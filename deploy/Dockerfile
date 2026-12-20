# Wheelit – production images (Phase 6e). Built from the repo root:
#   docker compose -f docker-compose.prod.yml --env-file .env.production build
# Two images: "api" (NestJS + Prisma + Chromium for PDF reports) and "web" (Caddy: the site + HTTPS).

# ---------- build: install once, build the API and the web app ----------
FROM node:24-bookworm-slim AS build
# openssl: Prisma picks its engine build by the openssl version it finds.
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
# Install scripts are not run (npm 11 asks to approve them). The ones that matter run explicitly: Prisma's
# schema engine (for "migrate deploy" at start – the running image cannot write to node_modules) here,
# the Prisma client below.
RUN npm ci --ignore-scripts --no-audit --no-fund \
 && node node_modules/@prisma/engines/scripts/postinstall.js
COPY . .
RUN cd apps/api && npx prisma generate && npx tsc -p tsconfig.build.json \
 && cd ../web && npx vite build

# ---------- api ----------
FROM node:24-bookworm-slim AS api
ENV NODE_ENV=production \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app
COPY --from=build /app /app
# Chromium for the report PDFs ("שמירה כ-PDF"), with the system libraries it needs.
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
 && node node_modules/playwright-core/cli.js install --with-deps chromium \
 && rm -rf /var/lib/apt/lists/* \
 && chmod +x deploy/api-start.sh
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["deploy/api-start.sh"]

# ---------- web: the built site + HTTPS ----------
FROM caddy:2-alpine AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
# The certificate modes (TLS_MODE): auto · files · internal.
COPY deploy/tls /etc/caddy/tls
COPY --from=build /app/apps/web/dist /srv
