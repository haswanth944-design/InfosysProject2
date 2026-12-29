# Multi-stage Dockerfile for NeuroForge Nexus frontend (nginx).
FROM node:20-alpine AS build
WORKDIR /app

ARG APP_VERSION=1.0.0
ARG GIT_SHA=local
ENV APP_VERSION=${APP_VERSION}
ENV GIT_SHA=${GIT_SHA}

COPY package.json ./
COPY index.html ./
COPY src ./src
COPY scripts ./scripts
COPY devops-service/src ./devops-service/src
COPY kafka-service/src ./kafka-service/src

RUN node scripts/build.js

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://localhost/version.json || exit 1
