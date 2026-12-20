FROM oven/bun@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
COPY src ./src
USER bun
EXPOSE 2600 2601
CMD ["bun", "src/api-main.ts"]
