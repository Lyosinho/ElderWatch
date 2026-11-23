# syntax=docker/dockerfile:1.7
# Imagem de produção do ElderWatch: a API (Fastify) serve também o painel web (build do Vite).
# Uso: docker compose up -d --build   (ver docs/DEPLOY.md)

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true
RUN corepack enable && corepack prepare pnpm@8.15.9 --activate
WORKDIR /app

# ---------------------------------------------------------------------------
# Dependências e build
# ---------------------------------------------------------------------------
FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/simulator/package.json apps/simulator/
COPY tools/pixel/package.json tools/pixel/
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
RUN pnpm install --frozen-lockfile
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
COPY apps/web apps/web
# a checagem de tipos do painel inclui o e2e-system, que importa o simulador
COPY apps/simulator apps/simulator
RUN pnpm --filter @elderwatch/web build \
 && pnpm --filter @elderwatch/api build \
 && pnpm --filter @elderwatch/api deploy --prod /out/api

# ---------------------------------------------------------------------------
# Execução
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    WEB_DIST=/app/web
WORKDIR /app/api
COPY --from=build --chown=node:node /out/api ./
COPY --from=build --chown=node:node /app/apps/web/dist /app/web
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
