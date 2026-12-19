const express = require('express');
const { pool } = require('../config/db');
const { requireAdmin } = require('../middleware/auth');
const { deleteStoredFile } = require('../config/storage');

const router = express.Router();

function generateApplicationCode() {
  const num = Math.floor(100000 + Math.random() * 900000);
  return `BDU2026-${num}`;
}

const VALID_METHODS = ['HOC_BA', 'THPT_QG', 'DGNL', 'XET_TUYEN_THANG'];
const VALID_STATUSES = ['PENDING', 'REVIEWING', 'NEED_INFO', 'APPROVED', 'REJECTED'];

// 1. Thí sinh đăng ký hồ sơ mới
router.post('/', async (req, res) => {
  try {
    const {
      full_name, cccd, dob, gender, phone, email, address,
      high_school, graduation_year, major_id, admission_method,
      subject_group, score, priority_area
    } = req.body || {};

    if (!full_name || !cccd || !dob || !phone || !email || !address || !high_school || !major_id || !admission_method || !subject_group || score === undefined) {
      return res.status(400).json({ error: 'Vui lòng điền đầy đủ các trường thông tin bắt buộc.' });
    }
    if (!/^[0-9]{9,12}$/.test(String(cccd).trim())) {
      return res.status(400).json({ error: 'Số CCCD/CMND phải gồm 9 đến 12 chữ số.' });
    }
    if (!VALID_METHODS.includes(admission_method)) {
      return res.status(400).json({ error: 'Phương thức xét tuyển không hợp lệ.' });
    }
    const numericScore = Number(score);
    if (Number.isNaN(numericScore) || numericScore < 0 || numericScore > 30) {
      return res.status(400).json({ error: 'Điểm xét tuyển phải nằm trong thang 0 - 30.' });
    }

    const [dup] = await pool.query(
      'SELECT application_code FROM applications WHERE cccd = ? AND major_id = ? LIMIT 1',
      [String(cccd).trim(), Number(major_id)]
    );
    if (dup.length > 0) {
      return res.status(409).json({
        error: `CCCD này đã đăng ký ngành này với mã hồ sơ ${dup[0].application_code}. Vui lòng dùng chức năng Tra cứu để cập nhật.`
      });
    }

    let appCode = generateApplicationCode();
    for (let i = 0; i < 5; i++) {
      const [exists] = await pool.query('SELECT id FROM applications WHERE application_code = ?', [appCode]);
      if (exists.length === 0) break;
      appCode = generateApplicationCode();
    }

    const [result] = await pool.query(
      `INSERT INTO applications (
        application_code, full_name, cccd, dob, gender, phone, email, address,
        high_school, graduation_year, major_id, admission_method, subject_group,
        score, priority_area, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')`,
      [
        appCode,
        String(full_name).trim(),
        String(cccd).trim(),
        dob,
        gender || 'Nam',
        String(phone).trim(),
        String(email).trim(),
        String(address).trim(),
        String(high_school).trim(),
        Number(graduation_year || 2026),
        Number(major_id),
        admission_method,
        String(subject_group).trim().toUpperCase(),
        numericScore,
        priority_area || 'KV2'
      ]
    );

    await pool.query(
      'INSERT INTO application_logs (application_id, action, detail, actor) VALUES (?, ?, ?, ?)',
      [result.insertId, 'Đăng ký hồ sơ mới', `Thí sinh nộp hồ sơ trực tuyến mã ${appCode}`, String(full_name).trim()]
    );

    res.status(201).json({
      message: 'Đăng ký hồ sơ xét tuyển thành công!',
      application: {
        id: result.insertId,
        application_code: appCode,
        full_name: String(full_name).trim(),
        status: 'PENDING'
      }
    });
  } catch (err) {
    console.error('[Applications] Create error:', err);
    res.status(500).json({ error: 'Không thể tạo hồ sơ xét tuyển.' });
  }
});

// 2. Tra cứu hồ sơ công khai theo Mã hồ sơ / CCCD / SĐT
router.get('/lookup', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q || q.length < 6) {
      return res.status(400).json({ error: 'Vui lòng nhập chính xác Mã hồ sơ, số CCCD hoặc SĐT (tối thiểu 6 ký tự).' });
    }

    const [apps] = await pool.query(
      `SELECT a.*, m.code AS major_code, m.name AS major_name, m.faculty AS major_faculty
       FROM applications a
       JOIN majors m ON a.major_id = m.id
       WHERE a.application_code = ? OR a.cccd = ? OR a.phone = ?
       ORDER BY a.created_at DESC`,
      [q, q, q]
    );

    if (apps.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy hồ sơ khớp với thông tin đã nhập.' });
    }

    const detailed = [];
    for (const app of apps) {
      const [docs] = await pool.query(
        'SELECT id, doc_type, original_name, storage_provider, mime_type, file_size, uploaded_at FROM documents WHERE application_id = ? ORDER BY uploaded_at DESC',
        [app.id]
      );
      const [logs] = await pool.query(
        'SELECT action, detail, actor, created_at FROM application_logs WHERE application_id = ? ORDER BY created_at DESC LIMIT 10',
        [app.id]
      );
      detailed.push({ ...app, documents: docs, logs });
    }

    res.json({ applications: detailed });
  } catch (err) {
    console.error('[Applications] Lookup error:', err);
    res.status(500).json({ error: 'Lỗi khi tra cứu hồ sơ.' });
  }
});

// 3. Thí sinh cập nhật thông tin hồ sơ (khi đang PENDING hoặc NEED_INFO, xác thực bằng CCCD)
router.put('/candidate/:code', async (req, res) => {
  try {
    const { code } = req.params;
    const { cccd, phone, email, address, high_school, major_id, admission_method, subject_group, score } = req.body || {};

    if (!cccd) {
      return res.status(400).json({ error: 'Cần xác nhận số CCCD để cập nhật thông tin.' });
    }

    const [rows] = await pool.query('SELECT * FROM applications WHERE application_code = ? LIMIT 1', [code]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy hồ sơ.' });
    }
    const app = rows[0];
    if (app.cccd !== String(cccd).trim()) {
      return res.status(403).json({ error: 'Số CCCD không khớp với hồ sơ.' });
    }
    if (!['PENDING', 'NEED_INFO'].includes(app.status)) {
      return res.status(400).json({ error: 'Hồ sơ đã được xét duyệt hoặc đang khóa, không thể tự chỉnh sửa.' });
    }

    const nextScore = score !== undefined ? Number(score) : app.score;
    if (Number.isNaN(nextScore) || nextScore < 0 || nextScore > 30) {
      return res.status(400).json({ error: 'Điểm xét tuyển phải từ 0 đến 30.' });
    }

    await pool.query(
      `UPDATE applications SET
        phone = ?, email = ?, address = ?, high_school = ?,
        major_id = ?, admission_method = ?, subject_group = ?, score = ?,
        status = IF(status = 'NEED_INFO', 'PENDING', status)
       WHERE id = ?`,
      [
        phone ? String(phone).trim() : app.phone,
        email ? String(email).trim() : app.email,
        address ? String(address).trim() : app.address,
        high_school ? String(high_school).trim() : app.high_school,
        major_id ? Number(major_id) : app.major_id,
        admission_method && VALID_METHODS.includes(admission_method) ? admission_method : app.admission_method,
        subject_group ? String(subject_group).trim().toUpperCase() : app.subject_group,
        nextScore,
        app.id
      ]
    );

    await pool.query(
      'INSERT INTO application_logs (application_id, action, detail, actor) VALUES (?, ?, ?, ?)',
      [app.id, 'Thí sinh cập nhật thông tin', 'Cập nhật hồ sơ đăng ký xét tuyển trực tuyến', app.full_name]
    );

    res.json({ message: 'Cập nhật thông tin hồ sơ thành công!' });
  } catch (err) {
    console.error('[Applications] Candidate update error:', err);
    res.status(500).json({ error: 'Không thể cập nhật thông tin hồ sơ.' });
  }
});

// 4. ADMIN: Danh sách hồ sơ có lọc & tìm kiếm
router.get('/admin', requireAdmin, async (req, res) => {
  try {
    const { search, status, major_id, method } = req.query;
    const conditions = [];
    const params = [];

    if (search && search.trim()) {
      const like = `%${search.trim()}%`;
      conditions.push('(a.application_code LIKE ? OR a.full_name LIKE ? OR a.cccd LIKE ? OR a.phone LIKE ? OR a.email LIKE ?)');
      params.push(like, like, like, like, like);
    }
    if (status && VALID_STATUSES.includes(status)) {
      conditions.push('a.status = ?');
      params.push(status);
    }
    if (major_id) {
      conditions.push('a.major_id = ?');
      params.push(Number(major_id));
    }
    if (method && VALID_METHODS.includes(method)) {
      conditions.push('a.admission_method = ?');
      params.push(method);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const [rows] = await pool.query(
      `SELECT a.*, m.code AS major_code, m.name AS major_name,
        (SELECT COUNT(*) FROM documents d WHERE d.application_id = a.id) AS doc_count
       FROM applications a
       JOIN majors m ON a.major_id = m.id
       ${whereClause}
       ORDER BY a.created_at DESC`,
      params
    );

    res.json({ applications: rows, total: rows.length });
  } catch (err) {
    console.error('[Applications] Admin list error:', err);
    res.status(500).json({ error: 'Không thể tải danh sách hồ sơ.' });
  }
});

// 5. ADMIN: Xuất CSV danh sách hồ sơ (UTF-8 BOM cho Excel)
router.get('/admin/export', requireAdmin, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT a.application_code, a.full_name, a.cccd, DATE_FORMAT(a.dob, '%Y-%m-%d') AS dob,
              a.gender, a.phone, a.email, a.high_school, m.code AS major_code, m.name AS major_name,
              a.admission_method, a.subject_group, a.score, a.priority_area, a.status, a.reviewer_note,
              DATE_FORMAT(a.created_at, '%Y-%m-%d %H:%i:%s') AS created_at
       FROM applications a
       JOIN majors m ON a.major_id = m.id
       ORDER BY a.created_at DESC`
    );

    const headers = [
      'Mã hồ sơ', 'Họ và tên', 'CCCD', 'Ngày sinh', 'Giới tính', 'SĐT', 'Email',
      'Trường THPT', 'Mã ngành', 'Tên ngành', 'Phương thức', 'Tổ hợp', 'Điểm',
      'Khu vực', 'Trạng thái', 'Ghi chú', 'Ngày nộp'
    ];
    const escapeCsv = (val) => {
      const s = val === null || val === undefined ? '' : String(val);
      return `"${s.replace(/"/g, '""')}"`;
    };

    const lines = [headers.map(escapeCsv).join(',')];
    for (const r of rows) {
      lines.push([
        r.application_code, r.full_name, r.cccd, r.dob, r.gender, r.phone, r.email,
        r.high_school, r.major_code, r.major_name, r.admission_method, r.subject_group,
        r.score, r.priority_area, r.status, r.reviewer_note, r.created_at
      ].map(escapeCsv).join(','));
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="bdu_ho_so_tuyen_sinh_2026.csv"');
    res.send('\uFEFF' + lines.join('\n'));
  } catch (err) {
    console.error('[Applications] Export CSV error:', err);
    res.status(500).json({ error: 'Lỗi khi xuất tệp CSV.' });
  }
});

// 6. ADMIN: Xem chi tiết 1 hồ sơ kèm tài liệu và nhật ký
router.get('/admin/:id', requireAdmin, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT a.*, m.code AS major_code, m.name AS major_name, m.faculty AS major_faculty
       FROM applications a
       JOIN majors m ON a.major_id = m.id
       WHERE a.id = ? LIMIT 1`,
      [Number(req.params.id)]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy hồ sơ.' });
    }
    const [docs] = await pool.query(
      'SELECT id, doc_type, original_name, storage_provider, mime_type, file_size, uploaded_at FROM documents WHERE application_id = ? ORDER BY uploaded_at DESC',
      [rows[0].id]
    );
    const [logs] = await pool.query(
      'SELECT action, detail, actor, created_at FROM application_logs WHERE application_id = ? ORDER BY created_at DESC',
      [rows[0].id]
    );
    res.json({ application: { ...rows[0], documents: docs, logs } });
  } catch (err) {
    console.error('[Applications] Admin detail error:', err);
    res.status(500).json({ error: 'Không thể tải chi tiết hồ sơ.' });
  }
});

// 7. ADMIN: Cập nhật trạng thái / ghi chú xét tuyển
router.put('/admin/:id', requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { status, reviewer_note, score, major_id } = req.body || {};

    const [rows] = await pool.query('SELECT * FROM applications WHERE id = ? LIMIT 1', [id]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy hồ sơ.' });
    }
    const current = rows[0];
    const nextStatus = status && VALID_STATUSES.includes(status) ? status : current.status;
    const nextNote = reviewer_note !== undefined ? reviewer_note : current.reviewer_note;
    const nextScore = score !== undefined ? Number(score) : current.score;
    const nextMajor = major_id ? Number(major_id) : current.major_id;

    await pool.query(
      'UPDATE applications SET status = ?, reviewer_note = ?, score = ?, major_id = ? WHERE id = ?',
      [nextStatus, nextNote, nextScore, nextMajor, id]
    );

    await pool.query(
      'INSERT INTO application_logs (application_id, action, detail, actor) VALUES (?, ?, ?, ?)',
      [
        id,
        `Cập nhật trạng thái -> ${nextStatus}`,
        nextNote || 'Cán bộ tuyển sinh cập nhật hồ sơ',
        req.user.fullName || req.user.email
      ]
    );

    res.json({ message: 'Cập nhật hồ sơ thành công!' });
  } catch (err) {
    console.error('[Applications] Admin update error:', err);
    res.status(500).json({ error: 'Không thể cập nhật hồ sơ.' });
  }
});

// 8. ADMIN: Xóa hồ sơ và toàn bộ tài liệu đính kèm trên S3/Local
router.delete('/admin/:id', requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [docs] = await pool.query('SELECT * FROM documents WHERE application_id = ?', [id]);
    for (const d of docs) {
      await deleteStoredFile(d);
    }
    const [result] = await pool.query('DELETE FROM applications WHERE id = ?', [id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Không tìm thấy hồ sơ.' });
    }
    res.json({ message: 'Đã xóa hồ sơ và toàn bộ tài liệu đính kèm.' });
  } catch (err) {
    console.error('[Applications] Admin delete error:', err);
    res.status(500).json({ error: 'Lỗi khi xóa hồ sơ.' });
  }
});

module.exports = router;
