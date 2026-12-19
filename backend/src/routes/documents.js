const express = require('express');
const multer = require('multer');
const { pool } = require('../config/db');
const { uploadFile, getDownloadUrl, deleteStoredFile } = require('../config/storage');
const { requireAdmin } = require('../middleware/auth');

const router = express.Router();

const ALLOWED_MIMES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp'
];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (req, file, cb) => {
    if (ALLOWED_MIMES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Chỉ chấp nhận tệp PDF, JPG, PNG hoặc WEBP (tối đa 10MB).'));
    }
  }
});

const VALID_DOC_TYPES = ['HOC_BA', 'CCCD', 'TOT_NGHIEP', 'ANH_THE', 'CHUNG_CHI', 'KHAC'];

// Tải lên tài liệu đính kèm cho mã hồ sơ (lưu lên Amazon S3 hoặc Local)
router.post('/application/:code', (req, res) => {
  upload.single('file')(req, res, async (uploadErr) => {
    if (uploadErr) {
      return res.status(400).json({ error: uploadErr.message });
    }
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'Vui lòng chọn tệp tài liệu cần tải lên.' });
      }
      const { code } = req.params;
      const docType = VALID_DOC_TYPES.includes(req.body.doc_type) ? req.body.doc_type : 'KHAC';

      const [apps] = await pool.query('SELECT id, application_code, full_name FROM applications WHERE application_code = ? LIMIT 1', [code]);
      if (apps.length === 0) {
        return res.status(404).json({ error: 'Không tìm thấy mã hồ sơ tương ứng.' });
      }
      const app = apps[0];

      const stored = await uploadFile(req.file, app.application_code);
      const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');

      const [result] = await pool.query(
        `INSERT INTO documents (application_id, doc_type, original_name, storage_key, storage_provider, mime_type, file_size)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [app.id, docType, originalName, stored.storageKey, stored.provider, req.file.mimetype, req.file.size]
      );

      await pool.query(
        'INSERT INTO application_logs (application_id, action, detail, actor) VALUES (?, ?, ?, ?)',
        [app.id, 'Tải lên tài liệu', `Tải tệp ${originalName} (${docType}) lên ${stored.provider.toUpperCase()}`, app.full_name]
      );

      res.status(201).json({
        message: `Tải lên tài liệu thành công (${stored.provider.toUpperCase()})!`,
        document: {
          id: result.insertId,
          doc_type: docType,
          original_name: originalName,
          storage_provider: stored.provider,
          file_size: req.file.size
        }
      });
    } catch (err) {
      console.error('[Documents] Upload error:', err);
      res.status(500).json({ error: 'Lỗi khi tải tài liệu lên hệ thống lưu trữ.' });
    }
  });
});

// Lấy đường dẫn xem/tải tệp (Presigned URL nếu lưu trên Amazon S3)
router.get('/:id/url', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM documents WHERE id = ? LIMIT 1', [Number(req.params.id)]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy tài liệu.' });
    }
    const result = await getDownloadUrl(rows[0]);
    res.json({
      id: rows[0].id,
      original_name: rows[0].original_name,
      ...result
    });
  } catch (err) {
    console.error('[Documents] Get URL error:', err);
    res.status(500).json({ error: 'Không thể tạo liên kết truy xuất tài liệu.' });
  }
});

// Xóa tài liệu (Admin)
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM documents WHERE id = ? LIMIT 1', [Number(req.params.id)]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy tài liệu.' });
    }
    await deleteStoredFile(rows[0]);
    await pool.query('DELETE FROM documents WHERE id = ?', [rows[0].id]);
    res.json({ message: 'Đã xóa tài liệu.' });
  } catch (err) {
    console.error('[Documents] Delete error:', err);
    res.status(500).json({ error: 'Lỗi khi xóa tài liệu.' });
  }
});

module.exports = router;
