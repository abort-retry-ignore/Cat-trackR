FROM node:20-alpine AS deps
WORKDIR /app
COPY package*.json ./
RUN npm install

FROM deps AS build
COPY . .
RUN npm run build

FROM node:20-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force && mkdir -p /app/data

COPY server.js ./
COPY lib ./lib
COPY public ./public
COPY --from=build /app/dist ./dist

EXPOSE 3005
CMD ["node", "server.js"]
