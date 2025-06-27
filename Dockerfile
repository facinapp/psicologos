FROM php:8.2-cli

# Install SQLite3 extension
RUN apt-get update && apt-get install -y \
    sqlite3 \
    libsqlite3-dev \
    && docker-php-ext-install pdo pdo_sqlite \
    && rm -rf /var/lib/apt/lists/*

# Set working directory
WORKDIR /var/www/html

# Create data directory for SQLite database
RUN mkdir -p /var/www/html/data

# Expose port 8080
EXPOSE 8080
