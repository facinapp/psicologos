#!/bin/bash

# OpenPsychologist - Easy Development Server Starter
# Usage: ./start.sh [PORT]

set -e

# Configuration
DEFAULT_PORT=8080
PORT=${1:-$DEFAULT_PORT}
PHP_ENV=${PHP_ENV:-development}

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

echo -e "${BLUE}🏥 OpenPsychologist Development Server${NC}"
echo -e "${BLUE}====================================${NC}"
echo ""

# Check if Docker is running
if ! docker info > /dev/null 2>&1; then
    echo -e "${RED}❌ Docker is not running. Please start Docker first.${NC}"
    exit 1
fi

# Check if docker-compose is available
if ! command -v docker &> /dev/null; then
    echo -e "${RED}❌ Docker is not installed.${NC}"
    exit 1
fi

# Create data directory if it doesn't exist
if [ ! -d "data" ]; then
    echo -e "${YELLOW}📁 Creating data directory...${NC}"
    mkdir -p data
fi

# Set environment variables
export PORT=$PORT
export PHP_ENV=$PHP_ENV

echo -e "${YELLOW}🔧 Configuration:${NC}"
echo -e "   Port: ${GREEN}$PORT${NC}"
echo -e "   Environment: ${GREEN}$PHP_ENV${NC}"
echo ""

# Build and start the application
echo -e "${YELLOW}🏗️  Building and starting the application...${NC}"

# Stop any existing containers
docker compose down --remove-orphans > /dev/null 2>&1 || true

# Build and start
docker compose up --build -d

# Wait for the application to be ready
echo -e "${YELLOW}⏳ Waiting for application to be ready...${NC}"
sleep 3

# Check if the application is running
if curl -f http://localhost:$PORT > /dev/null 2>&1; then
    echo ""
    echo -e "${GREEN}✅ Application is ready!${NC}"
    echo ""
    echo -e "${BLUE}🌐 Access your application:${NC}"
    echo -e "   Local: ${GREEN}http://localhost:$PORT${NC}"
    echo -e "   Network: ${GREEN}http://$(hostname -I | awk '{print $1}'):$PORT${NC}"
    echo ""
    echo -e "${BLUE}📝 Useful commands:${NC}"
    echo -e "   View logs: ${YELLOW}docker compose logs -f${NC}"
    echo -e "   Stop app: ${YELLOW}docker compose down${NC}"
    echo -e "   Restart: ${YELLOW}./start.sh $PORT${NC}"
    echo ""
else
    echo -e "${RED}❌ Application failed to start. Check logs with: docker compose logs${NC}"
    exit 1
fi
