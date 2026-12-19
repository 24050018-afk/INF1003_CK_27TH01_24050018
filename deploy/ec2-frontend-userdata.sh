#!/bin/bash
# User Data mẫu cho Launch Template tầng FRONTEND EC2 (Amazon Linux 2023 / Private Frontend Subnet)
# Thay <YOUR_GIT_REPO_URL> và <YOUR_INTERNAL_ALB_DNS> trước khi dùng

set -e
dnf update -y
dnf install -y nginx git gettext

mkdir -p /opt/bdu-app
cd /opt/bdu-app
git clone <YOUR_GIT_REPO_URL> app

rm -rf /usr/share/nginx/html/*
cp -r /opt/bdu-app/app/frontend/public/* /usr/share/nginx/html/

export BACKEND_URL="http://<YOUR_INTERNAL_ALB_DNS>:5000"
envsubst '${BACKEND_URL}' < /opt/bdu-app/app/frontend/nginx.conf.template > /etc/nginx/conf.d/bdu.conf

# Tắt cấu hình server mặc định nếu trùng cổng 80
sed -i '/listen       80;/d' /etc/nginx/nginx.conf || true

nginx -t
systemctl enable nginx
systemctl restart nginx
