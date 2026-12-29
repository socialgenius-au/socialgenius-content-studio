FROM node:20-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci

# VITE_API_URL is injected at build time — set it in Railway service variables
ARG VITE_API_URL
ENV VITE_API_URL=$VITE_API_URL
# Explicit acceptance build opt-in. Production defaults to off.
ARG VITE_COMMERCIAL_INTELLIGENCE_ENABLED=false
ENV VITE_COMMERCIAL_INTELLIGENCE_ENABLED=$VITE_COMMERCIAL_INTELLIGENCE_ENABLED
# Optional verified Social Genius profile URLs (hidden when not configured).
ARG VITE_SG_INSTAGRAM_URL
ARG VITE_SG_FACEBOOK_URL
ARG VITE_SG_LINKEDIN_URL
ENV VITE_SG_INSTAGRAM_URL=$VITE_SG_INSTAGRAM_URL
ENV VITE_SG_FACEBOOK_URL=$VITE_SG_FACEBOOK_URL
ENV VITE_SG_LINKEDIN_URL=$VITE_SG_LINKEDIN_URL

COPY . .
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
RUN npm install -g serve@14

COPY --from=builder /app/dist ./dist

EXPOSE 3000
CMD ["sh", "-c", "serve -s dist -l ${PORT:-3000}"]
