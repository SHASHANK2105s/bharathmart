FROM node:20-alpine AS build
RUN apk add --no-cache openssl
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate
RUN npm run build

FROM node:20-alpine
RUN apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
# `prisma` (the CLI) is a devDependency, so `npm ci --omit=dev` above does
# NOT install it here -- but docker-compose.yml's runtime command runs
# `npx prisma migrate deploy` against *this* image. Without the CLI
# present locally, that npx call would try to fetch an unpinned `prisma`
# version from the npm registry at container startup: an unnecessary
# runtime network dependency, and a version-drift risk against the
# pinned 5.19.1 that generated the client above (schema-engine/
# query-engine mismatches between CLI and client are a common source of
# migrate/generate failures). Copying the already-installed,
# already-`prisma generate`'d CLI + engines from the build stage avoids
# both problems entirely.
COPY --from=build /app/node_modules/prisma ./node_modules/prisma
COPY --from=build /app/node_modules/@prisma/engines ./node_modules/@prisma/engines
COPY --from=build /app/node_modules/.bin/prisma ./node_modules/.bin/prisma
COPY prisma ./prisma
RUN mkdir -p /app/uploads /app/data && chown -R node:node /app
USER node
EXPOSE 4000
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/index.js"]
