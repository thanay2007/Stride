FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/migrations ./migrations
COPY --from=build /app/lib ./lib
COPY package.json next.config.mjs ./
ENV STRIDE_DATA=/data NODE_ENV=production
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 3000
CMD ["npm","run","start"]
