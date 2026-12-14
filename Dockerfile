FROM node:22-alpine

RUN apk add --no-cache curl

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY . .

EXPOSE 8787
ENV PORT=8787
ENV NODE_ENV=production

# Make sure data directory exists
RUN mkdir -p data

CMD ["npm", "run", "serve"]
