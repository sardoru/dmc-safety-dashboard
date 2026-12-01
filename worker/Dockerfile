# Continuous Memphis PD Police Scanner Listener Worker
# Deployable to Fly.io, Railway, Render, or any container host.
FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=optional

COPY api ./api
COPY worker ./worker
COPY tsconfig.json ./

ENV NODE_ENV=production
ENV SCANNER_HEALTH_PORT=8787
EXPOSE 8787

CMD ["npx", "tsx", "worker/scanner-worker.ts"]
