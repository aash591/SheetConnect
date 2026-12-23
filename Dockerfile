# syntax=docker/dockerfile:1.7

# Stage 1: Dependencies
FROM node:26.15.1-alpine AS deps
WORKDIR /app

# Copy package files
COPY package.json package-lock.json* ./

# Install dependencies
RUN npm ci

# Compile maintenance commands with their dependencies; no npm/TS runner at runtime.
FROM deps AS tools
COPY scripts ./scripts
COPY src/lib/drizzle ./src/lib/drizzle
COPY src/lib/server-env.ts ./src/lib/server-env.ts
COPY src/lib/shared/permission-model.ts ./src/lib/shared/permission-model.ts
COPY src/lib/services/example-project.ts ./src/lib/services/example-project.ts
COPY tsconfig.json ./tsconfig.json
COPY src/utils/generate-jwt-secret.ts ./src/utils/generate-jwt-secret.ts
RUN node scripts/build-container-tools.cjs

# Stage 2: Builder
FROM node:26.15.1-alpine AS builder
WORKDIR /app

# Copy dependencies from deps stage
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Set environment variables for build
ENV NEXT_TELEMETRY_DISABLED=1

# Extract only build-safe values from the mounted env file.
# Secrets stay out of the Docker build context and are not copied into the image.
RUN --mount=type=secret,id=build_env,target=/run/secrets/build_env,required=false \
    if [ -f /run/secrets/build_env ]; then \
      grep -E '^(NEXT_PUBLIC_|VER=)' /run/secrets/build_env > .env.build || true; \
    fi

RUN set -a; \
    if [ -f .env.build ]; then . ./.env.build; fi; \
    set +a; \
    npm run build

# Drop files that get traced into the standalone output but aren't used at runtime.
# The *-linux-* sharp binaries are for glibc; Alpine uses the *-linuxmusl-* ones.
RUN cd .next/standalone && rm -rf \
    node_modules/typescript \
    node_modules/@img/*-linux-* \
    src scripts uploads "univer docs"

# Stage 3: Runner
FROM node:26.15.1-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

# Create a non-root user
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# Copy necessary files. Set ownership with --chown: a separate `chown -R` step
# would store a second copy of every file in its own layer.
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=tools --chown=nextjs:nodejs /app/.next/migration-toolkit/node_modules ./node_modules
COPY --from=tools --chown=nextjs:nodejs /app/.next/container-tools ./maintenance
COPY --from=tools --chown=nextjs:nodejs /app/src/lib/drizzle ./src/lib/drizzle
COPY --from=tools --chown=nextjs:nodejs /app/src/lib/shared/permission-model.ts ./src/lib/shared/permission-model.ts
COPY --from=builder --chown=nextjs:nodejs /app/drizzle.config.ts ./drizzle.config.ts
COPY --from=tools --chown=nextjs:nodejs /app/tsconfig.json ./tsconfig.json
COPY --from=tools --chown=nextjs:nodejs /app/scripts/docker-entrypoint.sh ./docker-entrypoint.sh
COPY --from=tools --chown=nextjs:nodejs /app/scripts/docker-migrate.sh ./docker-migrate.sh
COPY --from=tools --chown=nextjs:nodejs /app/scripts/runtime-secret.cjs ./maintenance/runtime-secret.cjs
RUN sed -i 's/\r$//' docker-entrypoint.sh docker-migrate.sh && chmod 755 docker-entrypoint.sh docker-migrate.sh

# Directories the app writes to at runtime
RUN mkdir -p uploads .next/cache config runtime-migrations && chown nextjs:nodejs uploads .next/cache config runtime-migrations

# Switch to non-root user
USER nextjs

# Expose port 3000
EXPOSE 3000

ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# Start the application
ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["serve"]
