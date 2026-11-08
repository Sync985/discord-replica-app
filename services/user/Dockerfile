FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY prisma ./prisma
COPY prisma.config.ts ./

# RUN npx prisma migrate deploy

COPY services/kafka ./services/kafka
COPY services/connection ./services/connection
COPY services/user ./services/user
COPY services/mongo ./services/mongo

EXPOSE 3001

CMD npm run migrate && node services/user/index.js

RUN DATABASE_URL="mysql://root:rootpassword@db_mysql:3306/messageplatform" npx prisma generate
