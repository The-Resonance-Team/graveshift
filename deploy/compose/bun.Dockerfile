# Shared image recipe for deployable apps: docker build --build-arg APP_PATH=packages/actuator
FROM oven/bun@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS base
WORKDIR /app
ARG APP_PATH

FROM base
ENV NODE_ENV=production
# Manifests first: a source-only change keeps the install layer cached.
COPY package.json bun.lock .bun-revision ./
COPY --parents apps/*/package.json packages/*/package.json ./
RUN test "$(bun --revision)" = "$(cat .bun-revision)"
# --ignore-scripts: no generation postinstall is needed; the Prisma 8 contract
# artifacts (contract.prisma, contract.json, contract.d.ts) are committed.
# --filter: only this app and the workspace packages it depends on, not the
# production dependencies of every workspace in the repo.
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile --production --ignore-scripts --filter "./${APP_PATH}..."
COPY tsconfig.base.json tsconfig.json ./
COPY apps ./apps
COPY packages ./packages
# Create and own the actuator state directory in the image. Docker copies this
# ownership into a new named volume, so the runtime user can write the store.
RUN mkdir -p /data/graveshift-actuator && chown -R bun:bun /data
WORKDIR /app/${APP_PATH}
USER bun
CMD ["bun", "src/index.ts"]
