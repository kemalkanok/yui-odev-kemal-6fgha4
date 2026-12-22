FROM node:20-alpine

# Prisma requires OpenSSL on Alpine Linux
RUN apk add --no-cache openssl

WORKDIR /usr/src/app

COPY package*.json ./
RUN npm install

COPY . .

# Generate Prisma Client
RUN npx prisma generate

EXPOSE 3000

# Push schema changes to DB and start the app
CMD ["sh", "-c", "npx prisma db push && npm run dev"]
