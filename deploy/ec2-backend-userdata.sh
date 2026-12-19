#!/bin/bash
# User Data mẫu cho Launch Template tầng BACKEND EC2 (Amazon Linux 2023 / Private Backend Subnet)
# Yêu cầu:
#   - Private Backend Subnet có route ra NAT Gateway để tải gói cài đặt
#   - Gắn IAM Instance Profile có quyền S3 (theo deploy/s3-iam-policy.json)
#   - Thay các giá trị <...> bằng thông số AWS thực tế của bạn

set -e
dnf update -y
dnf install -y nodejs git

mkdir -p /opt/bdu-app
cd /opt/bdu-app

# Clone mã nguồn từ Git repository của bạn
git clone <YOUR_GIT_REPO_URL> app
cd app/backend
npm install --omit=dev

cat << 'EOF' > /opt/bdu-app/app/backend/.env
PORT=5000
NODE_ENV=production
DB_HOST=<YOUR_RDS_MYSQL_ENDPOINT>
DB_PORT=3306
DB_USER=admin
DB_PASSWORD=<YOUR_RDS_PASSWORD>
DB_NAME=bdu_tuyensinh
JWT_SECRET=<YOUR_STRONG_JWT_SECRET>
STORAGE_MODE=s3
AWS_REGION=ap-southeast-1
S3_BUCKET_NAME=bdu-tuyensinh-docs-24050018
ENABLE_STRESS_TEST=true
EOF

cat << 'EOF' > /etc/systemd/system/bdu-backend.service
[Unit]
Description=BDU Tuyen Sinh Backend API
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/bdu-app/app/backend
ExecStart=/usr/bin/node src/server.js
Restart=always
RestartSec=5
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable bdu-backend
systemctl start bdu-backend
