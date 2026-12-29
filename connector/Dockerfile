# Build from the folder above: docker build -f connector/Dockerfile .
FROM node:22-slim
WORKDIR /app
COPY server/package.json server/package-lock.json server/
COPY connector/package.json connector/package-lock.json connector/
RUN npm --prefix server ci --omit=dev && npm --prefix connector ci --omit=dev --ignore-scripts
COPY server/*.js server/
COPY connector/*.js connector/
USER node
WORKDIR /app/connector
CMD ["node", "main.js"]
