FROM oven/bun@sha256:d76f5f5ba68697dcb3bfaa4ca2601c17bb00e43273085db1604e0a4e277e12a4
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
COPY src ./src
USER bun
EXPOSE 2600 2601
CMD ["bun", "src/api-main.ts"]
