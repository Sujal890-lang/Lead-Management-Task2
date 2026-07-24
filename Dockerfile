# Use Node.js 18 alpine for a lightweight image
FROM node:18-alpine

# Install build tools necessary for rebuilding sqlite3 bindings
RUN apk add --no-cache python3 make g++

WORKDIR /usr/src/app

# Copy package descriptors
COPY package*.json ./

# Install dependencies (only production packages)
RUN npm ci --only=production

# Rebuild sqlite3 binary for Alpine architecture
RUN npm rebuild sqlite3

# Copy application source code (ignoring tests/db/etc via .dockerignore)
COPY . .

# Set default production environment variables
ENV NODE_ENV=production
ENV PORT=3000
ENV JWT_SECRET=super_secret_digital_heroes_key
ENV DB_FILE=database.sqlite

# Expose port
EXPOSE 3000

# Run server
CMD ["node", "server.js"]
