const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'bdu-tuyensinh-dev-secret-2026';

function requireAdmin(req, res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Vui lòng đăng nhập tài khoản cán bộ tuyển sinh.' });
  }
  const token = header.slice(7);
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ.' });
  }
}

module.exports = { requireAdmin, JWT_SECRET };
