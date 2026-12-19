# FreshMart API + (optional) admin dashboard in one image
FROM node:22-alpine AS admin
WORKDIR /app/admin
COPY admin/package*.json ./
RUN npm ci
COPY admin/ ./
ARG VITE_API_URL=
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev
COPY backend/ ./
COPY --from=admin /app/admin/dist /app/admin/dist
ENV DATA_DIR=/data
VOLUME ["/data"]
EXPOSE 4000
CMD ["sh", "-c", "node src/seed.js && node src/index.js"]
