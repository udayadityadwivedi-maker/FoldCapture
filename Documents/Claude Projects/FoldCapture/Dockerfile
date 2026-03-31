FROM node:20-slim

# Install wget + ca-certs needed for Playwright's browser installer
RUN apt-get update && apt-get install -y \
    wget \
    ca-certificates \
    --no-install-recommends \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Node dependencies
COPY package*.json ./
RUN npm install

# Install Chromium + all its OS-level dependencies in one step
RUN npx playwright install chromium --with-deps

# Copy source
COPY . .

EXPOSE 3000

CMD ["node", "server.js"]
