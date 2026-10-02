FROM node:latest

WORKDIR /app

COPY package*.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./
COPY .env ./
RUN npm install

# Copy toàn bộ source code
COPY . .


# Command chạy server và client
CMD ["node", "my_node_app.js"]