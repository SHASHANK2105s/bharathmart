FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG VITE_API_URL=""
ARG VITE_SITE_URL=""
ARG VITE_GOOGLE_CLIENT_ID=""
ARG VITE_FACEBOOK_APP_ID=""
ARG VITE_VAPID_PUBLIC_KEY=""
ARG VITE_SUPPORT_WHATSAPP_NUMBER=""
ARG VITE_RAZORPAY_KEY_ID=""
ARG VITE_CRM_URL=""
ARG VITE_FREE_SHIPPING_THRESHOLD=499
ENV VITE_API_URL=$VITE_API_URL \
    VITE_SITE_URL=$VITE_SITE_URL \
    VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID \
    VITE_FACEBOOK_APP_ID=$VITE_FACEBOOK_APP_ID \
    VITE_VAPID_PUBLIC_KEY=$VITE_VAPID_PUBLIC_KEY \
    VITE_SUPPORT_WHATSAPP_NUMBER=$VITE_SUPPORT_WHATSAPP_NUMBER \
    VITE_RAZORPAY_KEY_ID=$VITE_RAZORPAY_KEY_ID \
    VITE_CRM_URL=$VITE_CRM_URL \
    VITE_FREE_SHIPPING_THRESHOLD=$VITE_FREE_SHIPPING_THRESHOLD
RUN npm run build

FROM nginx:1.27-alpine
ENV PORT=80
ENV BACKEND_ORIGIN=http://backend:4000
ENV CRM_ORIGIN=http://crm:5000
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/templates/default.conf.template
RUN printf '%s\n' \
  '#!/bin/sh' \
  'norm_origin() {' \
  '  v="$1"' \
  '  case "$v" in' \
  '    ""|http://*|https://*) printf "%s" "$v" ;;' \
  '    *.*) printf "https://%s" "$v" ;;' \
  '    *) if [ "${RENDER:-}" = "true" ]; then printf "https://%s.onrender.com" "$v"; else printf "https://%s" "$v"; fi ;;' \
  '  esac' \
  '}' \
  'export BACKEND_ORIGIN="$(norm_origin "${BACKEND_ORIGIN:-}")"' \
  'export CRM_ORIGIN="$(norm_origin "${CRM_ORIGIN:-}")"' \
  > /docker-entrypoint.d/15-render-origins.envsh && chmod +x /docker-entrypoint.d/15-render-origins.envsh
EXPOSE 80
