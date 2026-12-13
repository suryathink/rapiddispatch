# syntax=docker/dockerfile:1
# Build stage: install all deps and compile TypeScript.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY scripts ./scripts
COPY src ./src
RUN npm run build

# Runtime stage: production deps and compiled JS only, run as non-root.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
# Amazon's RDS certificate authorities, so DATABASE_URL can use sslmode=verify-full&sslrootcert=certs/rds-global-bundle.pem.
# The folder is created first: otherwise ADD creates it with the file's read-only mode and it cannot be entered.
RUN mkdir certs
ADD --chmod=444 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem certs/rds-global-bundle.pem
USER node
EXPOSE 4000
CMD ["node", "dist/index.js"]
