# Al Khadim web — production image.
#
#   docker build --build-arg NEXT_PUBLIC_SITE_URL=https://alkhadim.ae -t alkhadim-web .
#   docker build --target migrator -t alkhadim-migrate .        # one-off: prisma migrate deploy
#
#   docker run --rm --env-file .env.production alkhadim-migrate
#   docker run -d -p 3000:3000 --env-file .env.production \
#     -v alkhadim-uploads:/app/uploads alkhadim-web
#
# NEXT_PUBLIC_* values are baked into the browser bundle, so they are build args.

FROM node:22-alpine AS deps
WORKDIR /app
# `prisma generate` runs on install and reads prisma.config.ts, which needs a URL (not used to connect).
# The real DATABASE_URL comes from --env-file at run time and overrides this.
ENV DATABASE_URL=postgresql://placeholder:placeholder@localhost:5432/placeholder
COPY package*.json ./
COPY prisma ./prisma
COPY prisma.config.* ./
RUN npm ci

FROM deps AS builder
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_API_URL=
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_STANDALONE=1 \
    NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_TELEMETRY_DISABLED=1 \
    DATABASE_URL=postgresql://placeholder:placeholder@localhost:5432/placeholder
COPY . .
RUN npm run build

# Runs pending migrations, then exits.
FROM deps AS migrator
ENV NODE_ENV=production
CMD ["npx", "prisma", "migrate", "deploy"]

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN addgroup -S app && adduser -S app -G app
COPY --from=builder --chown=app:app /app/.next/standalone ./
COPY --from=builder --chown=app:app /app/.next/static ./.next/static
COPY --from=builder --chown=app:app /app/public ./public
# Local uploads (only used when R2 is not configured) must live on a persistent volume.
RUN mkdir -p /app/uploads && chown app:app /app/uploads
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
CMD ["node", "server.js"]
