# syntax=docker/dockerfile:1.7
# SPARK API. Build from the repository root:  docker build -f apps/api/Dockerfile -t spark-api .

FROM node:22.23.5-bookworm-slim AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @spark/api build
# production dependencies only (workspace packages are bundled into dist)
RUN pnpm --filter @spark/api deploy --prod --legacy /out

# The Playwright image carries the Chromium build that matches playwright-core, used for proposal PDFs.
FROM mcr.microsoft.com/playwright:v1.65.2-noble AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080
WORKDIR /app
COPY --from=build --chown=pwuser:pwuser /out/ ./
USER pwuser
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.mjs"]
