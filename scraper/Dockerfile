FROM python:3.11-slim

# Install OS dependencies required by Playwright Chromium
RUN apt-get update && apt-get install -y --no-install-recommends \
    wget \
    curl \
    libnss3 \
    libatk1.0-0 \
    libatk-bridge2.0-0 \
    libcups2 \
    libdrm2 \
    libxkbcommon0 \
    libxcomposite1 \
    libxdamage1 \
    libxrandr2 \
    libgbm1 \
    libasound2 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy dependencies and install Python packages
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Install Playwright browser dependencies
RUN playwright install chromium --with-deps

# Copy application source
COPY . .

# Bind to all container interfaces: a loopback-bound server is unreachable
# through Docker's published port mapping. Host-side exposure is controlled
# by the publisher's bind address (compose/CI bind to 127.0.0.1).
ENV HOST=0.0.0.0

EXPOSE 11235

HEALTHCHECK --interval=30s --timeout=10s --start-period=10s --retries=3 \
  CMD curl -f http://localhost:11235/health || exit 1

CMD ["python", "api_server.py"]
