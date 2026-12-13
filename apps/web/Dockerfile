# syntax=docker/dockerfile:1.7
# SPARK web app, served by Caddy with the API behind /api. Build from the repository root:
#   docker build -f apps/web/Dockerfile -t spark-web .

FROM node:22.23.5-bookworm-slim AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @spark/web build && pnpm bundle:check
# source maps stay out of the image (they are for error reporting, not for visitors)
RUN find apps/web/dist -name '*.map' -delete

FROM caddy:2.11.9-alpine AS runtime
# the base image's packages: apply the security fixes the image scan requires
RUN apk upgrade --no-cache
COPY apps/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
EXPOSE 80
