const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || 'rootpassword',
  database: process.env.DB_NAME || 'bdu_tuyensinh',
  waitForConnections: true,
  connectionLimit: 15,
  queueLimit: 0,
  charset: 'utf8mb4',
  allowPublicKeyRetrieval: true,
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined
});

async function waitForDb(retries = 15, delayMs = 2000) {
  for (let i = 1; i <= retries; i++) {
    try {
      const conn = await pool.getConnection();
      await conn.ping();
      conn.release();
      console.log('[DB] Kết nối MySQL thành công.');
      return true;
    } catch (err) {
      console.warn(`[DB] Lần thử ${i}/${retries} chưa kết nối được (${err.code || err.message}). Thử lại sau ${delayMs}ms...`);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw new Error('Không thể kết nối đến cơ sở dữ liệu MySQL sau nhiều lần thử.');
}

async function initDatabase() {
  await waitForDb();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id INT AUTO_INCREMENT PRIMARY KEY,
      username VARCHAR(100) NOT NULL UNIQUE,
      email VARCHAR(150) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      full_name VARCHAR(150) NOT NULL,
      role ENUM('ADMIN', 'STAFF') DEFAULT 'STAFF',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS application_logs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      application_id INT NOT NULL,
      action VARCHAR(100) NOT NULL,
      detail TEXT,
      actor VARCHAR(150) DEFAULT 'Thí sinh',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_log_app (application_id),
      CONSTRAINT fk_log_app FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  // Seed admin user if none
  const [userRows] = await pool.query('SELECT COUNT(*) AS total FROM users');
  if (userRows[0].total === 0) {
    const adminEmail = process.env.ADMIN_EMAIL || 'admin@bdu.edu.vn';
    const adminPass = process.env.ADMIN_PASSWORD || 'Admin@Bdu2026';
    const hash = await bcrypt.hash(adminPass, 10);
    await pool.query(
      'INSERT INTO users (username, email, password_hash, full_name, role) VALUES (?, ?, ?, ?, ?)',
      ['admin', adminEmail, hash, 'Cán bộ Tuyển sinh BDU', 'ADMIN']
    );
    console.log(`[DB] Đã khởi tạo tài khoản quản trị mặc định: ${adminEmail}`);
  }

  // Seed majors if empty
  const [majorRows] = await pool.query('SELECT COUNT(*) AS total FROM majors');
  if (majorRows[0].total === 0) {
    const majorsSeed = [
      ['7480107', 'Robot và Trí tuệ nhân tạo', 'Khoa Công nghệ Thông tin, Robot và AI', 'A00, A01, D01, C01', 120, 18.50, 'Đào tạo kỹ sư thiết kế hệ thống robot tự hành, học máy, thị giác máy tính và điện toán đám mây.'],
      ['7480201', 'Công nghệ thông tin', 'Khoa Công nghệ Thông tin, Robot và AI', 'A00, A01, D01, C01', 250, 18.00, 'Phát triển phần mềm, an toàn thông tin, dữ liệu lớn và kiến trúc hệ thống Cloud.'],
      ['7340101', 'Quản trị kinh doanh', 'Khoa Kinh tế', 'A00, A01, D01, C00', 220, 17.50, 'Quản trị doanh nghiệp hiện đại, khởi nghiệp, marketing số và quản trị vận hành.'],
      ['7510605', 'Logistics và Quản lý chuỗi cung ứng', 'Khoa Kinh tế', 'A00, A01, D01, C01', 180, 18.00, 'Quản trị kho bãi, vận tải quốc tế, xuất nhập khẩu và tối ưu chuỗi cung ứng.'],
      ['7380107', 'Luật kinh tế', 'Khoa Luật học', 'A00, A01, C00, D01', 150, 18.00, 'Pháp luật doanh nghiệp, thương mại quốc tế, đầu tư và giải quyết tranh chấp.'],
      ['7720201', 'Dược học', 'Khoa Dược', 'A00, B00, D07, A02', 140, 21.00, 'Bào chế dược phẩm, dược lâm sàng, kiểm nghiệm thuốc và quản lý cung ứng dược.'],
      ['7220201', 'Ngôn ngữ Anh', 'Khoa Ngoại ngữ', 'D01, D14, D15, A01', 160, 18.00, 'Tiếng Anh thương mại, biên phiên dịch và giảng dạy tiếng Anh chuẩn quốc tế.'],
      ['7510205', 'Công nghệ kỹ thuật ô tô', 'Khoa Công nghệ Kỹ thuật', 'A00, A01, C01, D01', 150, 17.50, 'Chẩn đoán, bảo dưỡng, thiết kế động cơ, xe điện và hệ thống điều khiển ô tô.']
    ];
    await pool.query(
      'INSERT INTO majors (code, name, faculty, subject_groups, quota, min_score, description) VALUES ?',
      [majorsSeed]
    );
    console.log('[DB] Đã khởi tạo 8 ngành đào tạo BDU.');
  }

  // Seed sample fictional applications if empty (dữ liệu giả lập kiểm thử)
  const [appRows] = await pool.query('SELECT COUNT(*) AS total FROM applications');
  if (appRows[0].total === 0) {
    const [majors] = await pool.query('SELECT id, code FROM majors ORDER BY id ASC');
    const getMajorId = (idx) => (majors[idx] ? majors[idx].id : majors[0].id);

    const sampleApps = [
      ['BDU2026-100001', 'Nguyễn Minh Khang', '074208000101', '2008-03-15', 'Nam', '0901000101', 'khang.demo@example.com', 'TP. Thủ Dầu Một, Bình Dương', 'THPT Chuyên Hùng Vương', 2026, getMajorId(0), 'HOC_BA', 'A01', 26.50, 'KV2', 'APPROVED', 'Hồ sơ đầy đủ, đạt điều kiện trúng tuyển sớm.'],
      ['BDU2026-100002', 'Trần Ngọc Thảo Vy', '074308000102', '2008-07-22', 'Nữ', '0901000102', 'vy.demo@example.com', 'TP. Thuận An, Bình Dương', 'THPT Trịnh Hoài Đức', 2026, getMajorId(1), 'THPT_QG', 'A00', 24.25, 'KV2', 'APPROVED', 'Điểm tổ hợp đạt chuẩn tuyển sinh.'],
      ['BDU2026-100003', 'Lê Hoàng Gia Bảo', '074208000103', '2008-11-05', 'Nam', '0901000103', 'bao.demo@example.com', 'TP. Dĩ An, Bình Dương', 'THPT Dĩ An', 2026, getMajorId(3), 'HOC_BA', 'D01', 23.80, 'KV2', 'REVIEWING', 'Đang đối chiếu bản scan học bạ lớp 12.'],
      ['BDU2026-100004', 'Phạm Thị Kim Ngân', '074308000104', '2008-01-19', 'Nữ', '0901000104', 'ngan.demo@example.com', 'TP. Bến Cát, Bình Dương', 'THPT Bến Cát', 2026, getMajorId(2), 'DGNL', 'D01', 22.40, 'KV2-NT', 'PENDING', null],
      ['BDU2026-100005', 'Võ Tấn Phát', '074208000105', '2008-05-30', 'Nam', '0901000105', 'phat.demo@example.com', 'Huyện Bàu Bàng, Bình Dương', 'THPT Bàu Bàng', 2026, getMajorId(0), 'THPT_QG', 'A00', 25.10, 'KV1', 'APPROVED', 'Đạt chuẩn ngành Robot & AI.'],
      ['BDU2026-100006', 'Đặng Quỳnh Anh', '074308000106', '2008-09-12', 'Nữ', '0901000106', 'anh.demo@example.com', 'TP. Tân Uyên, Bình Dương', 'THPT Huỳnh Văn Nghệ', 2026, getMajorId(5), 'HOC_BA', 'B00', 24.90, 'KV2-NT', 'NEED_INFO', 'Vui lòng bổ sung bản chụp CCCD rõ nét.'],
      ['BDU2026-100007', 'Huỳnh Đức Duy', '074208000107', '2008-04-08', 'Nam', '0901000107', 'duy.demo@example.com', 'TP. Thủ Đức, TP.HCM', 'THPT Thủ Đức', 2026, getMajorId(7), 'HOC_BA', 'A01', 16.50, 'KV3', 'REJECTED', 'Điểm xét tuyển chưa đạt ngưỡng nhận hồ sơ tối thiểu.'],
      ['BDU2026-100008', 'Ngô Thanh Trúc', '074308000108', '2008-12-01', 'Nữ', '0901000108', 'truc.demo@example.com', 'TP. Thủ Dầu Một, Bình Dương', 'THPT Võ Minh Đức', 2026, getMajorId(6), 'XET_TUYEN_THANG', 'D01', 27.20, 'KV2', 'APPROVED', 'Có chứng chỉ IELTS 7.0, đủ điều kiện xét tuyển thẳng.']
    ];

    await pool.query(
      `INSERT INTO applications (
        application_code, full_name, cccd, dob, gender, phone, email, address,
        high_school, graduation_year, major_id, admission_method, subject_group,
        score, priority_area, status, reviewer_note
      ) VALUES ?`,
      [sampleApps]
    );

    const [inserted] = await pool.query('SELECT id, status, application_code FROM applications');
    const logs = inserted.map((row) => [
      row.id,
      'Nộp hồ sơ trực tuyến',
      `Khởi tạo hồ sơ mẫu ${row.application_code} (trạng thái: ${row.status})`,
      'Hệ thống'
    ]);
    await pool.query(
      'INSERT INTO application_logs (application_id, action, detail, actor) VALUES ?',
      [logs]
    );
    console.log('[DB] Đã khởi tạo 8 hồ sơ mẫu giả lập phục vụ kiểm thử.');
  }
}

module.exports = { pool, initDatabase };
