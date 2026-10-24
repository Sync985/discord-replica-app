FROM node:latest

WORKDIR /app

COPY package*.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./


# RUN DATABASE_URL="mysql://root:rootpassword@localhost:3306/messageplatform" npm install
# RUN DATABASE_URL="mysql://root:rootpassword@localhost:3306/messageplatform" npx prisma generate

# Copy toàn bộ source code
COPY . .

EXPOSE 3000

CMD ["npm", "services/auth/index.js"]