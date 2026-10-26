FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY services/common ./services/common
COPY services/kafka ./services/kafka

CMD ["node", "services/kafka/admin.js"]