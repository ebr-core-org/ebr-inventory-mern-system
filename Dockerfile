# One container for the whole app: Express serves the API (/api) and the built React app.

# 1. Build the frontend (needs devDependencies such as vite).
FROM node:22-alpine AS frontend
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# 2. Compile the backend (TypeScript and JavaScript) into backend/dist, then keep only the
#    production dependencies. A type error stops the build here.
FROM node:22-alpine AS backend
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci
COPY backend/ ./
RUN npm run build && npm prune --omit=dev

# 3. Run the compiled backend, which also serves the built frontend (CLIENT_DIST, see backend/src/app.js).
FROM node:22-alpine
# Dates like "today" use the server's time zone; without this the container runs on UTC.
RUN apk add --no-cache tzdata
ENV NODE_ENV=production PORT=5000 TZ=Asia/Manila CLIENT_DIST=/app/frontend/dist
WORKDIR /app
# package.json marks the compiled files as CommonJS ("type": "commonjs").
COPY backend/package.json backend/
COPY --from=backend /app/backend/node_modules backend/node_modules
COPY --from=backend /app/backend/dist backend/dist
COPY --from=frontend /app/frontend/dist frontend/dist
USER node
EXPOSE 5000
CMD ["node", "--enable-source-maps", "backend/dist/server.js"]
