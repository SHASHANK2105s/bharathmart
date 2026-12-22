FROM node:22-alpine

WORKDIR /app

# Build dependencies required for native better-sqlite3 addon on Alpine Linux,
# plus wget for container healthchecks.
RUN apk add --no-cache python3 make g++ wget

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .

RUN mkdir -p /data/uploads

ENV NODE_ENV=production
ENV PORT=5000
ENV DATABASE_PATH=/data/technopac.db
ENV UPLOAD_DIR=/data/uploads

EXPOSE 5000

HEALTHCHECK --interval=10s --timeout=5s --retries=10 --start-period=15s \
  CMD wget -qO- http://127.0.0.1:5000/api/health || exit 1

CMD ["node", "server.js"]
