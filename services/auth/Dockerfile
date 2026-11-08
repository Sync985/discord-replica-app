FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY prisma ./prisma
COPY prisma.config.ts ./

COPY services/kafka ./services/kafka
COPY services/common ./services/common
COPY services/connection ./services/connection
COPY services/auth ./services/auth
COPY services/mongo ./services/mongo

EXPOSE 3000

CMD npm run migrate && node services/auth/index.js

RUN DATABASE_URL="mysql://root:rootpassword@db_mysql:3306/messageplatform" npx prisma generate
