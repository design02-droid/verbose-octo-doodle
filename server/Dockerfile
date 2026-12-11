# Company server for the Hansagreen BOQ Analyzer.
# docker build -t hansagreen-boq-server .   (run `npm run seed` first so the master data is inside the image)
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=optional || npm install --omit=optional
COPY tsconfig.json ./
COPY src ./src
RUN npx tsc -p .

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json* ./
RUN (npm ci --omit=dev || npm install --omit=dev) && npm install --no-save pg && npm cache clean --force
COPY --from=build /app/build ./build
COPY seed ./seed
RUN mkdir -p /app/data && chown node:node /app/data
# server.config.json, the database and the update files live in the volume; the Anthropic key comes from the environment.
# A host folder mounted here must be writable by the container user: chown -R 1000:1000 ./data
VOLUME ["/app/data"]
ENV HG_SERVER_CONFIG=/app/data/server.config.json
EXPOSE 8443
USER node
CMD ["node", "build/index.js"]
