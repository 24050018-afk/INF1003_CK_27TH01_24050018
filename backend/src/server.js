require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const os = require('os');
const { initDatabase } = require('./config/db');
const { LOCAL_UPLOAD_DIR } = require('./config/storage');

const systemRoutes = require('./routes/system');
const authRoutes = require('./routes/auth');
const majorRoutes = require('./routes/majors');
const applicationRoutes = require('./routes/applications');
const documentRoutes = require('./routes/documents');
const statsRoutes = require('./routes/stats');

const app = express();
const PORT = Number(process.env.PORT || 5000);

app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(cors());
app.use(morgan('combined'));
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true }));

// Gắn header nhận diện Backend instance/task phục vụ kiểm thử Internal ALB Load Balancing
app.use((req, res, next) => {
  res.setHeader('X-Backend-Host', os.hostname());
  next();
});

// Phục vụ tệp đính kèm cục bộ khi chạy STORAGE_MODE=local
app.use('/uploads', express.static(LOCAL_UPLOAD_DIR));

// Đăng ký các nhóm API
app.use('/api', systemRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/majors', majorRoutes);
app.use('/api/applications', applicationRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/stats', statsRoutes);

app.use((req, res) => {
  res.status(404).json({ error: 'API endpoint không tồn tại.' });
});

app.use((err, req, res, next) => {
  console.error('[Server] Unhandled error:', err);
  res.status(500).json({ error: 'Đã xảy ra lỗi nội bộ máy chủ.' });
});

initDatabase()
  .then(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`[BDU Backend] Đang chạy trên cổng ${PORT} | Node: ${os.hostname()}`);
    });
  })
  .catch((err) => {
    console.error('[BDU Backend] Khởi tạo thất bại:', err);
    process.exit(1);
  });
