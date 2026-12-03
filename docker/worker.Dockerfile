FROM node:22-alpine AS base

FROM base AS deps
WORKDIR /app

COPY package.json package-lock.json ./
# gato:workspaces:start
COPY packages/create-gato-app/package.json ./packages/create-gato-app/package.json
COPY packages/crypto/package.json ./packages/crypto/package.json
COPY packages/env/package.json ./packages/env/package.json
COPY packages/eslint-config/package.json ./packages/eslint-config/package.json
COPY packages/gato-cli/package.json ./packages/gato-cli/package.json
COPY packages/observability/package.json ./packages/observability/package.json
# gato:workspaces:end
RUN npm ci --ignore-scripts

FROM base AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

ENV CHECKPOINT_DISABLE=1
RUN npx prisma generate
RUN npm run worker:build

FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV CHECKPOINT_DISABLE=1

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 worker

COPY --from=builder --chown=worker:nodejs /app/.worker ./.worker
COPY --from=builder --chown=worker:nodejs /app/prisma ./prisma

USER worker

EXPOSE 3100

HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:${JOBS_WORKER_PORT:-3100}/health || exit 1

CMD ["node", ".worker/worker.mjs"]
