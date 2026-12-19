const express = require('express');
const { pool } = require('../config/db');

const router = express.Router();

router.get('/overview', async (req, res) => {
  try {
    const [[summary]] = await pool.query(`
      SELECT
        COUNT(*) AS total_applications,
        SUM(CASE WHEN status = 'APPROVED' THEN 1 ELSE 0 END) AS approved_count,
        SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) AS pending_count,
        SUM(CASE WHEN status = 'REVIEWING' THEN 1 ELSE 0 END) AS reviewing_count,
        SUM(CASE WHEN status = 'NEED_INFO' THEN 1 ELSE 0 END) AS need_info_count,
        SUM(CASE WHEN status = 'REJECTED' THEN 1 ELSE 0 END) AS rejected_count,
        ROUND(AVG(score), 2) AS avg_score
      FROM applications
    `);

    const [[docSummary]] = await pool.query(`
      SELECT
        COUNT(*) AS total_documents,
        SUM(CASE WHEN storage_provider = 's3' THEN 1 ELSE 0 END) AS s3_documents
      FROM documents
    `);

    const [byMajor] = await pool.query(`
      SELECT m.code, m.name, m.quota, COUNT(a.id) AS count,
             SUM(CASE WHEN a.status = 'APPROVED' THEN 1 ELSE 0 END) AS approved
      FROM majors m
      LEFT JOIN applications a ON a.major_id = m.id
      GROUP BY m.id
      ORDER BY count DESC, m.id ASC
    `);

    const [byMethod] = await pool.query(`
      SELECT admission_method AS method, COUNT(*) AS count
      FROM applications
      GROUP BY admission_method
      ORDER BY count DESC
    `);

    const [byDate] = await pool.query(`
      SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS date, COUNT(*) AS count
      FROM applications
      GROUP BY DATE_FORMAT(created_at, '%Y-%m-%d')
      ORDER BY date ASC
      LIMIT 14
    `);

    res.json({
      summary: {
        total_applications: Number(summary.total_applications || 0),
        approved_count: Number(summary.approved_count || 0),
        pending_count: Number(summary.pending_count || 0),
        reviewing_count: Number(summary.reviewing_count || 0),
        need_info_count: Number(summary.need_info_count || 0),
        rejected_count: Number(summary.rejected_count || 0),
        avg_score: Number(summary.avg_score || 0),
        total_documents: Number(docSummary.total_documents || 0),
        s3_documents: Number(docSummary.s3_documents || 0)
      },
      byMajor,
      byMethod,
      byDate
    });
  } catch (err) {
    console.error('[Stats] Overview error:', err);
    res.status(500).json({ error: 'Không thể tải dữ liệu thống kê.' });
  }
});

module.exports = router;
