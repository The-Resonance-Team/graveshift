# Shared image recipe for deployable apps: docker build --build-arg APP_PATH=packages/actuator
FROM oven/bun@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8
WORKDIR /app
ARG APP_PATH
ENV NODE_ENV=production
COPY package.json bun.lock .bun-revision ./
COPY apps ./apps
COPY packages ./packages
RUN test "$(bun --revision)" = "$(cat .bun-revision)"
RUN bun install --frozen-lockfile --production
# Create and own the actuator state directory in the image. Docker copies this
# ownership into a new named volume, so the runtime user can write the store.
RUN mkdir -p /data/graveshift-actuator && chown -R bun:bun /data
WORKDIR /app/${APP_PATH}
USER bun
CMD ["bun", "src/index.ts"]
