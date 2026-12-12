# syntax=docker/dockerfile:1.7
# SPARK as one service on Render: the API serves the web app too (WEB_DIR). Built by Render from the
# repository root (render.yaml); locally:  docker build -f deploy/render/Dockerfile -t spark-render .

FROM node:22.23.5-bookworm-slim AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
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
USER pwuser
EXPOSE 10000
CMD ["node", "dist/server.mjs"]
