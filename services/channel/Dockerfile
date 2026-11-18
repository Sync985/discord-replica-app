FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY prisma ./prisma
COPY prisma.config.ts ./

# RUN npx prisma migrate deploy

COPY services/kafka ./services/kafka
COPY services/common ./services/common
COPY services/connection ./services/connection
COPY services/channel ./services/channel
COPY services/mongo ./services/mongo
COPY services/user ./services/user

EXPOSE 3003

CMD npm run migrate && node services/channel/index.js

RUN DATABASE_URL="mysql://root:rootpassword@db_mysql:3306/messageplatform" npx prisma generate
