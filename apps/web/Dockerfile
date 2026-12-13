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

# Caddy 2.11.9, built with the two Go modules whose older versions had fixed HIGH advisories. The
# official 2.11.9 image pins them at the older versions, and apk cannot change a Go binary.
FROM golang:1.26-alpine AS caddy
WORKDIR /src
RUN go mod init caddy-build \
  && go get github.com/caddyserver/caddy/v2/cmd/caddy@v2.11.9 \
  && go get github.com/klauspost/compress@v1.20.2 golang.org/x/net@v0.62.0 \
  && CGO_ENABLED=0 go build -trimpath -o /caddy github.com/caddyserver/caddy/v2/cmd/caddy

FROM alpine:3.22 AS runtime
# the base image's packages: apply the security fixes the image scan requires
RUN apk upgrade --no-cache && apk add --no-cache ca-certificates
COPY --from=caddy /caddy /usr/bin/caddy
COPY apps/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
ENV XDG_CONFIG_HOME=/config XDG_DATA_HOME=/data
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
EXPOSE 80
