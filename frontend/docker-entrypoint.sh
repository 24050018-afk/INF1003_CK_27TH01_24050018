#!/bin/sh
set -e

: "${BACKEND_URL:=http://backend:5000}"
export BACKEND_URL

envsubst '${BACKEND_URL}' < /etc/nginx/templates/default.conf.template > /etc/nginx/conf.d/default.conf

echo "[BDU Frontend] Khởi động Nginx -> Proxy API đến: ${BACKEND_URL}"
exec nginx -g 'daemon off;'
