# Use the official Playwright image — has Chromium + all system deps pre-installed
FROM mcr.microsoft.com/playwright:v1.50.0-jammy

WORKDIR /app

# Install Node dependencies first (layer-cached unless package.json changes)
COPY package*.json ./
RUN npm ci --omit=dev

# Copy source
COPY . .

# Expose web server port
EXPOSE 3000

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=15s \
  CMD curl -f http://localhost:3000/ || exit 1

CMD ["node", "server.js"]
