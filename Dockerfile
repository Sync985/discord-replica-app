FROM node:latest

WORKDIR /app

COPY package*.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN DATABASE_URL="mysql://root:build-only@localhost:3306/messageplatform" npm install
RUN DATABASE_URL="mysql://root:build-only@localhost:3306/messageplatform" npx prisma generate

# Copy toàn bộ source code
COPY . .


CMD ["npm", "start"]