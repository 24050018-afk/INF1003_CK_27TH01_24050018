-- Hệ thống Web Tuyển sinh Trường Đại học Bình Dương (BDU)
-- Schema MySQL 8.0 - Phục vụ triển khai AWS RDS MySQL (3-Tier Architecture)

CREATE DATABASE IF NOT EXISTS bdu_tuyensinh
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE bdu_tuyensinh;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(100) NOT NULL UNIQUE,
  email VARCHAR(150) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  role ENUM('ADMIN', 'STAFF') DEFAULT 'STAFF',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS majors (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(20) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  faculty VARCHAR(200) NOT NULL,
  subject_groups VARCHAR(200) NOT NULL,
  quota INT DEFAULT 100,
  min_score DECIMAL(4,2) DEFAULT 18.00,
  description TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS applications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  application_code VARCHAR(30) NOT NULL UNIQUE,
  full_name VARCHAR(150) NOT NULL,
  cccd VARCHAR(20) NOT NULL,
  dob DATE NOT NULL,
  gender ENUM('Nam', 'Nữ', 'Khác') DEFAULT 'Nam',
  phone VARCHAR(20) NOT NULL,
  email VARCHAR(150) NOT NULL,
  address VARCHAR(255) NOT NULL,
  high_school VARCHAR(200) NOT NULL,
  graduation_year INT DEFAULT 2026,
  major_id INT NOT NULL,
  admission_method ENUM('HOC_BA', 'THPT_QG', 'DGNL', 'XET_TUYEN_THANG') NOT NULL,
  subject_group VARCHAR(20) NOT NULL,
  score DECIMAL(4,2) NOT NULL,
  priority_area ENUM('KV1', 'KV2-NT', 'KV2', 'KV3') DEFAULT 'KV2',
  status ENUM('PENDING', 'REVIEWING', 'NEED_INFO', 'APPROVED', 'REJECTED') DEFAULT 'PENDING',
  reviewer_note TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_app_code (application_code),
  INDEX idx_cccd (cccd),
  INDEX idx_phone (phone),
  INDEX idx_status (status),
  INDEX idx_major (major_id),
  CONSTRAINT fk_app_major FOREIGN KEY (major_id) REFERENCES majors(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS documents (
  id INT AUTO_INCREMENT PRIMARY KEY,
  application_id INT NOT NULL,
  doc_type ENUM('HOC_BA', 'CCCD', 'TOT_NGHIEP', 'ANH_THE', 'CHUNG_CHI', 'KHAC') DEFAULT 'KHAC',
  original_name VARCHAR(255) NOT NULL,
  storage_key VARCHAR(500) NOT NULL,
  storage_provider ENUM('s3', 'local') DEFAULT 'local',
  mime_type VARCHAR(100) NOT NULL,
  file_size INT NOT NULL,
  uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_doc_app (application_id),
  CONSTRAINT fk_doc_app FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS application_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  application_id INT NOT NULL,
  action VARCHAR(100) NOT NULL,
  detail TEXT,
  actor VARCHAR(150) DEFAULT 'Thí sinh',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_log_app (application_id),
  CONSTRAINT fk_log_app FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
) ENGINE=InnoDB;

INSERT IGNORE INTO majors (code, name, faculty, subject_groups, quota, min_score, description) VALUES
('7480107', 'Robot và Trí tuệ nhân tạo', 'Khoa Công nghệ Thông tin, Robot và AI', 'A00, A01, D01, C01', 120, 18.50, 'Đào tạo kỹ sư thiết kế hệ thống robot tự hành, học máy, thị giác máy tính và điện toán đám mây.'),
('7480201', 'Công nghệ thông tin', 'Khoa Công nghệ Thông tin, Robot và AI', 'A00, A01, D01, C01', 250, 18.00, 'Phát triển phần mềm, an toàn thông tin, dữ liệu lớn và kiến trúc hệ thống Cloud.'),
('7340101', 'Quản trị kinh doanh', 'Khoa Kinh tế', 'A00, A01, D01, C00', 220, 17.50, 'Quản trị doanh nghiệp hiện đại, khởi nghiệp, marketing số và quản trị vận hành.'),
('7510605', 'Logistics và Quản lý chuỗi cung ứng', 'Khoa Kinh tế', 'A00, A01, D01, C01', 180, 18.00, 'Quản trị kho bãi, vận tải quốc tế, xuất nhập khẩu và tối ưu chuỗi cung ứng.'),
('7380107', 'Luật kinh tế', 'Khoa Luật học', 'A00, A01, C00, D01', 150, 18.00, 'Pháp luật doanh nghiệp, thương mại quốc tế, đầu tư và giải quyết tranh chấp.'),
('7720201', 'Dược học', 'Khoa Dược', 'A00, B00, D07, A02', 140, 21.00, 'Bào chế dược phẩm, dược lâm sàng, kiểm nghiệm thuốc và quản lý cung ứng dược.'),
('7220201', 'Ngôn ngữ Anh', 'Khoa Ngoại ngữ', 'D01, D14, D15, A01', 160, 18.00, 'Tiếng Anh thương mại, biên phiên dịch và giảng dạy tiếng Anh chuẩn quốc tế.'),
('7510205', 'Công nghệ kỹ thuật ô tô', 'Khoa Công nghệ Kỹ thuật', 'A00, A01, C01, D01', 150, 17.50, 'Chẩn đoán, bảo dưỡng, thiết kế động cơ, xe điện và hệ thống điều khiển ô tô.');
