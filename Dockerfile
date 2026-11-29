FROM node:24-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY migrations ./migrations
COPY scripts ./scripts
COPY tsconfig.json ./
ENV NODE_ENV=production
USER node
EXPOSE 8080
CMD ["node", "src/index.ts"]
