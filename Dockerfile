# ─────────────────────────────────────────────
# Dub — Production Dockerfile
# ─────────────────────────────────────────────

FROM oven/bun:1 AS base
WORKDIR /app

# Install dependencies
COPY package.json bun.lock* ./
RUN bun install --frozen-lockfile --production

# Copy source
COPY src/ ./src/

# Expose API port
EXPOSE 3000

# Health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD curl -f http://localhost:3000/health || exit 1

# Start the API server
CMD ["bun", "run", "src/main.ts", "--server"]
