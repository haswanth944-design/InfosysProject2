# NeuroForge Nexus - static web app served by nginx.
#   docker build -t neuroforge-nexus:1.0.1 --build-arg APP_VERSION=1.0.1 --build-arg GIT_SHA=abc1234 .
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json ./
COPY scripts ./scripts
COPY index.html ./
COPY src ./src
COPY .env ./.env
ARG APP_VERSION=dev
ARG GIT_SHA=unknown
ENV APP_VERSION=$APP_VERSION GIT_SHA=$GIT_SHA
RUN node scripts/build.js

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1/healthz || exit 1
