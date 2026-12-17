# syntax=docker/dockerfile:1.7

# Stage 1: Dependencies
FROM node:20-alpine AS deps
WORKDIR /app

# Copy package files
COPY package.json package-lock.json* ./

# Install dependencies
RUN npm ci

# Stage 2: Builder
FROM node:20-alpine AS builder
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
FROM node:20-alpine AS runner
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

# Directories the app writes to at runtime
RUN mkdir -p uploads .next/cache && chown nextjs:nodejs uploads .next/cache

# Switch to non-root user
USER nextjs

# Expose port 3000
EXPOSE 3000

ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# Start the application
CMD ["node", "server.js"]
