# Shared image recipe for deployable apps: docker build --build-arg APP_PATH=packages/actuator
FROM oven/bun@sha256:d76f5f5ba68697dcb3bfaa4ca2601c17bb00e43273085db1604e0a4e277e12a4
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
