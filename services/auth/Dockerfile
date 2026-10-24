FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY prisma ./prisma
COPY prisma.config.ts ./
RUN DATABASE_URL="mysql://root:rootpassword@db_mysql:3306/messageplatform" npx prisma generate

COPY services/common ./services/common
COPY services/connection ./services/connection
COPY services/auth ./services/auth

EXPOSE 3000

CMD ["node", "services/auth/index.js"]
