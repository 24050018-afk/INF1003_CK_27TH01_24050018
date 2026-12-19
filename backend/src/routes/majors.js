const express = require('express');
const { pool } = require('../config/db');

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT m.*, COUNT(a.id) AS total_applications
      FROM majors m
      LEFT JOIN applications a ON a.major_id = m.id
      GROUP BY m.id
      ORDER BY m.id ASC
    `);
    res.json({ majors: rows });
  } catch (err) {
    console.error('[Majors] Error:', err);
    res.status(500).json({ error: 'Không thể tải danh sách ngành đào tạo.' });
  }
});

module.exports = router;
