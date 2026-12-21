# Shared image recipe for deployable apps: docker build --build-arg APP_PATH=packages/actuator
FROM oven/bun@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS base
WORKDIR /app
ARG APP_PATH

# apps/api imports a generated Prisma client (apps/api/src/generated is
# gitignored), and generation needs the prisma CLI, a devDependency. This
# throwaway stage installs the workspace once and generates the client only
# when the target app is the api.
FROM base AS prisma-client
COPY package.json bun.lock .bun-revision ./
COPY --parents apps/*/package.json packages/*/package.json ./
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile --ignore-scripts
# Workspace tsconfigs extend the root one; Prisma reads them during generate.
COPY tsconfig.base.json tsconfig.json ./
COPY apps ./apps
COPY packages ./packages
RUN mkdir -p apps/api/src/generated \
 && if [ "$APP_PATH" = "apps/api" ]; then bun run --filter @graveshift/api prisma:generate; fi

FROM base
ENV NODE_ENV=production
# Manifests first: a source-only change keeps the install layer cached.
COPY package.json bun.lock .bun-revision ./
COPY --parents apps/*/package.json packages/*/package.json ./
RUN test "$(bun --revision)" = "$(cat .bun-revision)"
# --ignore-scripts: the root postinstall needs the prisma CLI (devDependency,
# absent here); the generated client arrives from the stage above.
# --filter: only this app and the workspace packages it depends on, not the
# production dependencies of every workspace in the repo.
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile --production --ignore-scripts --filter "./${APP_PATH}..."
COPY tsconfig.base.json tsconfig.json ./
COPY apps ./apps
COPY packages ./packages
COPY --from=prisma-client /app/apps/api/src/generated ./apps/api/src/generated
# Create and own the actuator state directory in the image. Docker copies this
# ownership into a new named volume, so the runtime user can write the store.
RUN mkdir -p /data/graveshift-actuator && chown -R bun:bun /data
WORKDIR /app/${APP_PATH}
USER bun
CMD ["bun", "src/index.ts"]
