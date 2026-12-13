# syntax=docker/dockerfile:1.7
# Built in CI only (PLAN §2, §6). Context: repo root. docker build -f infra/docker/superadmin.Dockerfile .
ARG NODE_IMAGE=node:26.15.0-alpine

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
# Node 25 and later no longer ship corepack, so pnpm is installed directly.
RUN npm install --global --no-audit --no-fund pnpm@10.34.5

FROM base AS prune
WORKDIR /repo
COPY . .
RUN pnpm dlx turbo@2.11.5 prune @bs/superadmin --docker

FROM base AS build
WORKDIR /repo
ARG VITE_SENTRY_DSN
ENV VITE_SENTRY_DSN=$VITE_SENTRY_DSN
# Local-only additive arg: bake the platform API URL into the super admin SPA for
# shifted-port local stacks. Empty in CI -> the localhost:4000 fallback applies unchanged.
ARG VITE_PLATFORM_API_URL
ENV VITE_PLATFORM_API_URL=$VITE_PLATFORM_API_URL
COPY --from=prune /repo/out/json/ .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile
COPY --from=prune /repo/out/full/ .
RUN pnpm turbo run build --filter=@bs/superadmin

FROM nginxinc/nginx-unprivileged:1.29-alpine AS runtime
COPY infra/docker/superadmin.nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/superadmin/dist /usr/share/nginx/html
EXPOSE 8080
# Traefik sends no traffic until the first probe passes, and Coolify drops the old container a few seconds after
# starting the new one, so probe every second while starting.
HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --start-interval=1s --retries=3 CMD wget -qO- http://127.0.0.1:8080/health >/dev/null || exit 1
