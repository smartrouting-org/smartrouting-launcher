FROM node:22-alpine
WORKDIR /collector
COPY package.json ./
RUN npm install --omit=dev && npm cache clean --force
COPY collector.mjs ./
USER node
CMD ["node", "collector.mjs"]
