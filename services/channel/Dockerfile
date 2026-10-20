FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY prisma ./prisma
COPY prisma.config.ts ./
RUN DATABASE_URL="mysql://root:build-only@localhost:3306/messageplatform" npx prisma generate

COPY connection ./connection
COPY services ./services

CMD ["node", "services/channel/index.js"]
