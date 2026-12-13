# syntax=docker/dockerfile:1.7
# Built in CI only (PLAN §2). Context: repo root.  docker build -f infra/docker/platform.Dockerfile .
ARG NODE_IMAGE=node:26.15.0-alpine

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
# Node 25 and later no longer ship corepack, so pnpm is installed directly.
RUN npm install --global --no-audit --no-fund pnpm@10.34.5

FROM base AS prune
WORKDIR /repo
COPY . .
RUN pnpm dlx turbo@2.11.5 prune @bs/platform --docker

FROM base AS build
WORKDIR /repo
COPY --from=prune /repo/out/json/ .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile
COPY --from=prune /repo/out/full/ .
RUN pnpm turbo run build --filter=@bs/platform

FROM ${NODE_IMAGE} AS runtime
ARG APP_VERSION=dev
ENV APP_VERSION=${APP_VERSION}
ENV NODE_ENV=production PORT=4000
WORKDIR /app
# Single-file bundle (esbuild). The only node_modules is sharp (native image library): Marketing uploads read each image's
# size with it (ADR-042). Its version must match packages/domain/package.json (apps/platform/test/image-sharp.test.ts checks).
# npm picks the musl prebuilt binary for this Alpine image.
RUN npm install --no-save --no-audit --no-fund --omit=dev --ignore-scripts=false sharp@0.35.6  && npm cache clean --force  && rm -f package.json package-lock.json
COPY --from=build --chown=node:node /repo/apps/platform/dist ./dist
USER node
EXPOSE 4000
# Traefik sends no traffic until the first probe passes, and Coolify drops the old container a few seconds after
# starting the new one, so probe every second while starting.
HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --start-interval=1s --retries=3   CMD wget -qO- http://127.0.0.1:4000/health >/dev/null || exit 1
CMD ["node", "--enable-source-maps", "dist/main.js"]
