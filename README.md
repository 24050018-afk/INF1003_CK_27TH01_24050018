# Hệ thống Web Tuyển sinh Trường Đại học Bình Dương (BDU) — Kiến trúc 3-Tier AWS

Mã nguồn ứng dụng Web 3-Tier phục vụ học phần **Điện toán đám mây (INF1003)**, thiết kế sẵn sàng để triển khai trên cả hai phương án **Amazon EC2 (ASG + 2 ALB)** và **Amazon ECS (ECR + Fargate/EC2 + 2 ALB)**, tích hợp **RDS MySQL**, **Amazon S3** và **Route 53**.

## 1. Cấu trúc thư mục

```
BDU_WebTuyenSinh_3Tier/
├── frontend/                 # Tầng Web (Nginx + HTML/CSS/JS + Chart.js)
│   ├── Dockerfile
│   ├── nginx.conf.template   # Reverse proxy /api -> Internal ALB + endpoint /health
│   ├── docker-entrypoint.sh
│   └── public/
├── backend/                  # Tầng Ứng dụng (Node.js + Express + MySQL2 + AWS SDK S3 v3)
│   ├── Dockerfile
│   ├── .env.example
│   ├── package.json
│   └── src/
├── database/
│   └── init.sql              # Schema MySQL & dữ liệu ngành đào tạo mẫu
├── deploy/                   # Mẫu triển khai AWS (EC2 User Data, ECS Task Definition, IAM Policy)
└── docker-compose.yml        # Chạy thử trọn bộ 3 tầng trên máy cá nhân
```

## 2. Chức năng chính đã tích hợp

1. **Đăng ký xét tuyển trực tuyến:** Sinh mã hồ sơ tự động (`BDU2026-XXXXXX`), kiểm tra trùng CCCD theo ngành, hỗ trợ tải lên tài liệu đính kèm ngay khi nộp.
2. **Quản lý hồ sơ (Cán bộ tuyển sinh):** Đăng nhập bảo mật JWT (`admin@bdu.edu.vn` / `Admin@Bdu2026`), tìm kiếm/lọc đa điều kiện, thẩm định/duyệt/yêu cầu bổ sung/từ chối, ghi nhật ký xử lý, xuất CSV.
3. **Lưu trữ & truy xuất tài liệu qua Amazon S3:** Tải lên Học bạ/CCCD/Giấy CNTN/Ảnh thẻ (PDF/JPG/PNG tối đa 10MB). Khi đặt `STORAGE_MODE=s3`, Backend tự dùng **IAM Role** của EC2/ECS (không hardcode Access Key) và trả **Presigned URL** (hiệu lực 15 phút) giúp giữ S3 Bucket hoàn toàn private (*Block all public access*).
4. **Tra cứu & cập nhật hồ sơ:** Tra cứu theo Mã hồ sơ / CCCD / SĐT, xem trạng thái, tải tài liệu, tự bổ sung tài liệu và cập nhật thông tin khi hồ sơ chưa duyệt.
5. **Thống kê tuyển sinh:** Biểu đồ theo ngành, trạng thái, phương thức xét tuyển và bảng chỉ tiêu.
6. **Hỗ trợ kiểm thử Cloud (ALB, Health Check, Auto Scaling):**
   - Frontend Health Check: `GET /health` (trả về `hostname` của Frontend node).
   - Backend Health Check: `GET /api/health` (kiểm tra kết nối RDS MySQL và trả `hostname` của Backend node).
   - Trang chủ hiển thị trực tiếp **Frontend Node + Backend Node** để chứng minh Load Balancing khi bấm làm mới.
   - Nút **Giả lập tải CPU** trong trang Quản trị (`POST /api/system/stress`) kích hoạt tải CPU ở tiến trình con (không làm gián đoạn Health Check) để kích hoạt CloudWatch Alarm và Auto Scaling Scale-out/Scale-in.

## 3. Chạy thử nhanh trên máy cá nhân (Local)

### Cách 1: Dùng Docker Compose (Khuyên dùng)
```bash
docker compose up --build
```
Sau khi khởi động xong:
- Truy cập Website: `http://localhost:8080`
- Kiểm tra API Health: `http://localhost:5000/api/health`
- Đăng nhập Quản trị: `admin@bdu.edu.vn` / `Admin@Bdu2026`

### Cách 2: Chạy trực tiếp Backend bằng Node.js
1. Chạy MySQL và import `database/init.sql` (hoặc tạo DB `bdu_tuyensinh`, Backend tự khởi tạo bảng khi chạy).
2. Sao chép `backend/.env.example` thành `backend/.env`, cập nhật thông tin MySQL.
3. Chạy lệnh:
```bash
cd backend
npm install
npm start
```

## 4. Hướng dẫn triển khai lên AWS (EC2 & ECS)

### Bước chung (Hạ tầng dùng chung cho cả 2 phương án)
1. **VPC (`10.18.0.0/16`):** Tạo tối thiểu 2 AZ với các subnet: Public, Private Frontend, Private Backend, Private Database; gắn IGW, NAT Gateway và Route Table.
2. **RDS MySQL:** Tạo trong Private Database Subnet (database name: `bdu_tuyensinh`). Backend sẽ tự tạo bảng và dữ liệu mẫu ngay lần chạy đầu.
3. **Amazon S3:** Tạo bucket (bật *Block all public access*), tạo IAM Policy theo `deploy/s3-iam-policy.json` và gắn vào IAM Role cho EC2/ECS.
4. **Security Groups phân tầng:**
   - `SG-Public-ALB`: Inbound HTTP 80 / HTTPS 443 từ `0.0.0.0/0`.
   - `SG-Frontend`: Inbound TCP 80 chỉ từ `SG-Public-ALB`.
   - `SG-Internal-ALB`: Inbound TCP 5000 chỉ từ `SG-Frontend`.
   - `SG-Backend`: Inbound TCP 5000 chỉ từ `SG-Internal-ALB`.
   - `SG-RDS`: Inbound TCP 3306 chỉ từ `SG-Backend`.

### Phương án 1: Triển khai trên Amazon EC2
- Tạo **Internal ALB** (Private Backend Subnet, Target Group cổng `5000`, Health Check `/api/health`).
- Tạo Launch Template Backend dùng script mẫu `deploy/ec2-backend-userdata.sh` (gắn IAM Role S3), gắn vào Auto Scaling Group Backend.
- Tạo **Internet-facing ALB** (Public Subnet, Target Group cổng `80`, Health Check `/health`).
- Tạo Launch Template Frontend dùng script mẫu `deploy/ec2-frontend-userdata.sh` (điền DNS của Internal ALB vào `BACKEND_URL`), gắn vào Auto Scaling Group Frontend.
- Trỏ bản ghi Alias trong **Route 53** về DNS của Internet-facing ALB.

### Phương án 2: Triển khai trên Amazon ECS (Fargate / EC2)
1. Tạo 2 repository trên **Amazon ECR**: `bdu-tuyensinh-frontend` và `bdu-tuyensinh-backend`.
2. Build và push Docker image:
```bash
aws ecr get-login-password --region ap-southeast-1 | docker login --username AWS --password-stdin <ACCOUNT_ID>.dkr.ecr.ap-southeast-1.amazonaws.com

docker build -t bdu-tuyensinh-backend ./backend
docker tag bdu-tuyensinh-backend:latest <ACCOUNT_ID>.dkr.ecr.ap-southeast-1.amazonaws.com/bdu-tuyensinh-backend:latest
docker push <ACCOUNT_ID>.dkr.ecr.ap-southeast-1.amazonaws.com/bdu-tuyensinh-backend:latest

docker build -t bdu-tuyensinh-frontend ./frontend
docker tag bdu-tuyensinh-frontend:latest <ACCOUNT_ID>.dkr.ecr.ap-southeast-1.amazonaws.com/bdu-tuyensinh-frontend:latest
docker push <ACCOUNT_ID>.dkr.ecr.ap-southeast-1.amazonaws.com/bdu-tuyensinh-frontend:latest
```
3. Tạo **Task Definition** theo mẫu `deploy/ecs-task-backend.json` (gắn `taskRoleArn` có quyền S3) và `deploy/ecs-task-frontend.json` (truyền biến `BACKEND_URL=http://<INTERNAL_ALB_DNS>:5000`).
4. Tạo **ECS Service** cho Backend (gắn Internal ALB + Service Auto Scaling) và Frontend (gắn Internet-facing ALB + Service Auto Scaling).

## 5. Lưu ý bảo mật trước khi nộp bài
- Không commit tệp `.env`, mật khẩu RDS, Access Key hoặc Secret Access Key lên Git hoặc chụp vào báo cáo/video.
- Giải phóng tài nguyên AWS (NAT Gateway, ALB, RDS, EC2/ECS) sau khi hoàn tất ghi hình và lưu minh chứng.
