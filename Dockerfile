FROM node:22-slim

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@12.29.0 --activate

COPY .npmrc package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/mobile/package.json ./apps/mobile/

RUN pnpm --filter @calos/api... install --frozen-lockfile

COPY packages/shared ./packages/shared
COPY apps/api ./apps/api

ENV NODE_ENV=production
ENV PORT=8080

EXPOSE 8080

CMD ["./node_modules/.bin/tsx", "apps/api/src/dev-server.ts"]
