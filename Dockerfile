# Kelime Merdiveni çok oyunculu sunucusu
# Derleme:  docker build -t word-ladder-server .
# Çalıştır: docker run -p 3000:3000 -e CORS_ORIGINS=https://sidarkincal.github.io word-ladder-server

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
RUN npm ci --no-audit --no-fund
COPY packages/core packages/core
COPY apps/server apps/server
# npm run build tarayıcı oyununu da (index.html) derler; bunun için web/ ve scripts/ gerekli
COPY web web
COPY scripts scripts
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:22-alpine
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/packages/core/package.json packages/core/
COPY --from=build /app/packages/core/dist packages/core/dist
COPY --from=build /app/packages/core/data packages/core/data
COPY --from=build /app/apps/server/package.json apps/server/
COPY --from=build /app/apps/server/dist/src apps/server/dist/src
# Sunucu oyunu / adresinde verir (web.controller.ts: /app/index.html)
COPY --from=build /app/index.html ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "apps/server/dist/src/main.js"]
