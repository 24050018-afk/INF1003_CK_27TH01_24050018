const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool } = require('../config/db');
const { requireAdmin, JWT_SECRET } = require('../middleware/auth');

const router = express.Router();

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Vui lòng nhập email và mật khẩu.' });
    }
    const [rows] = await pool.query(
      'SELECT id, username, email, password_hash, full_name, role FROM users WHERE email = ? OR username = ? LIMIT 1',
      [email.trim(), email.trim()]
    );
    if (rows.length === 0) {
      return res.status(401).json({ error: 'Sai tài khoản hoặc mật khẩu.' });
    }
    const user = rows[0];
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      return res.status(401).json({ error: 'Sai tài khoản hoặc mật khẩu.' });
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, fullName: user.full_name, role: user.role },
      JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '12h' }
    );

    res.json({
      token,
      user: { id: user.id, username: user.username, email: user.email, fullName: user.full_name, role: user.role }
    });
  } catch (err) {
    console.error('[Auth] Login error:', err);
    res.status(500).json({ error: 'Lỗi hệ thống khi đăng nhập.' });
  }
});

router.get('/me', requireAdmin, (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;
