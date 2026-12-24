# The demo app has no npm dependencies, so the image is only the Bun runtime
# plus the source. The Alpine variant is ~229 MB instead of ~449 MB for the
# Debian one; everything the app uses (Bun.serve, Bun.SQL, Bun.CryptoHasher,
# Buffer) ships inside the runtime. No install step means no cache mount to win.
FROM oven/bun@sha256:7e147893b5d516a55e86dddb9e2613c9ff255533f43d88ae870f5fc86e897645
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
COPY src ./src
USER bun
EXPOSE 2600 2601
CMD ["bun", "src/api-main.ts"]
