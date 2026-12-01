FROM node:24-slim AS build
WORKDIR /app
ENV ONNXRUNTIME_NODE_INSTALL=skip
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY scripts/fetch-model.ts ./scripts/fetch-model.ts
ENV MODEL_CACHE_DIR=/app/models
RUN node scripts/fetch-model.ts && HF_HUB_OFFLINE=1 node scripts/fetch-model.ts

FROM node:24-slim
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/models ./models
COPY package*.json tsconfig.json ./
COPY src ./src
COPY migrations ./migrations
COPY scripts ./scripts
COPY knowledge ./knowledge
ENV NODE_ENV=production \
    MODEL_CACHE_DIR=/app/models \
    HF_HUB_OFFLINE=1
USER node
EXPOSE 8080
CMD ["node", "src/index.ts"]
