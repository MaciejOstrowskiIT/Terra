# syntax=docker/dockerfile:1
FROM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
COPY public ./public
# TypeScript includes the test sources; the build does not run tests.
COPY tests ./tests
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
