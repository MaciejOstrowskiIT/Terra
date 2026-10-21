# syntax=docker/dockerfile:1
FROM node:24-alpine AS build
ARG VITE_GAME_SERVER_URL
ENV VITE_GAME_SERVER_URL=$VITE_GAME_SERVER_URL
WORKDIR /app

COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
COPY public ./public
# TypeScript includes the test sources; the build does not run tests.
COPY tests ./tests
COPY server ./server
RUN npm run build

FROM nginxinc/nginx-unprivileged:stable-alpine AS production
COPY deploy/nginx.conf /etc/nginx/nginx.conf
COPY --from=build --chown=101:101 /app/dist /usr/share/nginx/html

USER 101:101
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1

# Run directly: the image entrypoint's config-rewriting scripts are unnecessary.
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]

FROM node:24-alpine AS server-build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY src ./src
COPY server ./server
COPY scripts/build-server.mjs ./scripts/build-server.mjs
COPY tsconfig.json ./
RUN npx tsc --noEmit -p server/tsconfig.json && node scripts/build-server.mjs
RUN npm prune --omit=dev --no-audit --no-fund

FROM node:24-alpine AS game-server
ENV NODE_ENV=production
WORKDIR /app
COPY --from=server-build --chown=node:node /app/node_modules ./node_modules
COPY --from=server-build --chown=node:node /app/package.json ./package.json
COPY --from=server-build --chown=node:node /app/dist-server ./dist-server
USER node
EXPOSE 2567
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=4 \
  CMD node -e "fetch('http://127.0.0.1:2567/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist-server/index.mjs"]

# Keep an unqualified docker build compatible with the existing frontend image.
FROM production AS default
