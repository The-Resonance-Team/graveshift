# syntax=docker/dockerfile:1
# Shared image recipe for deployable apps: docker build --build-arg APP_PATH=packages/actuator
FROM oven/bun:1.5.0-alpine@sha256:7e147893b5d516a55e86dddb9e2613c9ff255533f43d88ae870f5fc86e897645 AS base
WORKDIR /app
ARG APP_PATH

# apps/api imports a generated Prisma client (apps/api/src/generated is
# gitignored), and generation needs the prisma CLI, a devDependency. This
# throwaway stage installs the workspace once and generates the client only
# when the target app is the api.
FROM base AS prisma-client
COPY package.json bun.lock ./
COPY patches ./patches
COPY --parents apps/*/package.json packages/*/package.json ./
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile --ignore-scripts
COPY tsconfig.base.json tsconfig.json ./
COPY apps ./apps
COPY packages ./packages
RUN mkdir -p apps/api/src/generated \
 && if [ "$APP_PATH" = "apps/api" ]; then bun run --filter @graveshift/api prisma:generate; fi

FROM base
ENV NODE_ENV=production
# Manifests first: a source-only change keeps the install layer cached.
COPY package.json bun.lock ./
COPY patches ./patches
COPY --parents apps/*/package.json packages/*/package.json ./
# --ignore-scripts: the root postinstall needs the prisma CLI (devDependency,
# absent here); the generated client arrives from the stage above.
# --filter: only this app and the workspace packages it depends on, not the
# production dependencies of every workspace in the repo.
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile --production --ignore-scripts --filter "./${APP_PATH}..."
COPY apps ./apps
COPY packages ./packages
COPY --from=prisma-client /app/apps/api/src/generated ./apps/api/src/generated
# Create and own the actuator state directory in the image. Docker copies this
# ownership into a new named volume, so the runtime user can write the store.
RUN mkdir -p /data/graveshift-actuator && chown -R bun:bun /data
WORKDIR /app/${APP_PATH}
USER bun
# Both apps serve GET /healthz: the api on its config port (3000), the actuator
# on PORT (2603 default). Probe the env override first, then both defaults.
HEALTHCHECK --interval=10s --timeout=3s --retries=3 --start-period=10s \
  CMD ["bun", "-e", "const ps=[process.env.PORT,2603,3000].filter(Boolean);(async()=>{for(const p of ps){try{if((await fetch('http://127.0.0.1:'+p+'/healthz')).ok)process.exit(0)}catch{}}process.exit(1)})()"]
CMD ["bun", "src/main.ts"]
