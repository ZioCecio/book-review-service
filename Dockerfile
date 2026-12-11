# --- Build: compile TypeScript to dist/ -----------------------------------
FROM node:24-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# --- Runtime: production dependencies and compiled code only --------------
FROM node:24-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist
COPY drizzle ./drizzle

USER node

# The same image runs the API, both workers and the migrations;
# docker-compose.yaml overrides the command for each of them.
CMD ["node", "dist/api/main.js"]
