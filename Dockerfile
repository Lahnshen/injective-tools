# syntax=docker/dockerfile:1
# Injective Tools in one image: the Hono API on Bun, serving the built web app on the same port.
#   docker build -t injective-tools .
#   docker run -p 8790:8790 injective-tools        → http://localhost:8790
ARG BUN_VERSION=1.3.14

# 1. Build the web app (SvelteKit, adapter-static) into apps/web/build.
FROM oven/bun:${BUN_VERSION} AS web
WORKDIR /app/apps/web
COPY apps/web/package.json apps/web/bun.lock apps/web/.npmrc ./
RUN bun install --frozen-lockfile
COPY apps/web/ ./
# VITE_* variables are read at build time; pass them with --build-arg if you need non-default endpoints.
ARG VITE_API_URL VITE_BRIDGE_API_URL VITE_LCD_URL VITE_GRPC_URL VITE_INDEXER_URL VITE_EVM_RPC_URL
RUN bun run build

# 2. The API's runtime dependencies (Bun runs the TypeScript directly, so no dev dependencies).
FROM oven/bun:${BUN_VERSION} AS api-deps
WORKDIR /app/apps/api
COPY apps/api/package.json apps/api/bun.lock ./
RUN bun install --frozen-lockfile --production

# 3. Runtime: apps/api and apps/web/build only, at the same paths as in the repo (STATIC_DIR's default finds the build).
FROM oven/bun:${BUN_VERSION}-slim
WORKDIR /app
# DATA_DIR: the API's cache files (governance proposals and NFT collections take a while to rebuild); mount a volume to
# keep them.
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8790 DATA_DIR=/app/data
COPY --from=api-deps /app/apps/api/node_modules apps/api/node_modules
COPY apps/api/package.json apps/api/tsconfig.json apps/api/
COPY apps/api/src apps/api/src
COPY --from=web /app/apps/web/build apps/web/build
# Files stay root-owned and read-only to the app; it runs as the image's unprivileged `bun` user, which may write
# only to DATA_DIR.
RUN mkdir -p /app/data && chown bun:bun /app/data
VOLUME /app/data
USER bun
EXPOSE 8790
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
	CMD ["bun", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["bun", "apps/api/src/index.ts"]
