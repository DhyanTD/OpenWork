FROM oven/bun:1.5.0
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --production --frozen-lockfile --ignore-scripts
COPY src/ ./src/
COPY drizzle/ ./drizzle/
USER bun
ENV HOST=0.0.0.0
EXPOSE 3045
CMD ["bun", "src/index.ts"]
