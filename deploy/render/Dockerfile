# syntax=docker/dockerfile:1.7
# SPARK as one service on Render: the API serves the web app too (WEB_DIR). Built by Render from the
# repository root (render.yaml); locally:  docker build -f deploy/render/Dockerfile -t spark-render .

FROM node:22.23.5-bookworm-slim AS build
RUN corepack enable
WORKDIR /repo
# The manifests and the install come before the source: a code change does not reinstall the dependencies.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc turbo.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/desktop/package.json apps/desktop/package.json
COPY apps/mobile/package.json apps/mobile/package.json
COPY apps/sheet-script/package.json apps/sheet-script/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/api-client/package.json packages/api-client/package.json
COPY packages/domain/package.json packages/domain/package.json
COPY packages/engine-lite/package.json packages/engine-lite/package.json
COPY packages/engine/package.json packages/engine/package.json
COPY packages/i18n/package.json packages/i18n/package.json
COPY packages/regulation/package.json packages/regulation/package.json
COPY packages/templates/package.json packages/templates/package.json
COPY packages/ui/package.json packages/ui/package.json
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @spark/api build && pnpm --filter @spark/web build
# production dependencies only (workspace packages are bundled into dist)
RUN pnpm --filter @spark/api deploy --prod --legacy /out \
  && cp -r apps/web/dist /out/web \
  && find /out/web -name "*.map" -delete

# The Playwright image carries the Chromium build that matches playwright-core, used for proposal PDFs.
FROM mcr.microsoft.com/playwright:v1.65.2-noble AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=10000 \
    WEB_DIR=/app/web
WORKDIR /app
COPY --from=build --chown=pwuser:pwuser /out/ ./
# the base image's OS and the npm it carries: apply the security fixes the image scan requires
USER root
RUN apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y --no-install-recommends \
  && rm -rf /var/lib/apt/lists/* \
  && rm -rf /usr/local/lib/node_modules /usr/lib/node_modules
USER pwuser
EXPOSE 10000
CMD ["node", "dist/server.mjs"]
