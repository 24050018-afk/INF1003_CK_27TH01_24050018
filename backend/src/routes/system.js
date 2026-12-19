const express = require('express');
const os = require('os');
const { spawn } = require('child_process');
const { pool } = require('../config/db');
const { STORAGE_MODE, S3_BUCKET_NAME, AWS_REGION } = require('../config/storage');
const { requireAdmin } = require('../middleware/auth');

const router = express.Router();

// Health Check Endpoint cho Internal ALB Target Group & ECS/Docker
router.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.status(200).json({
      status: 'healthy',
      tier: 'backend',
      hostname: os.hostname(),
      db: 'connected',
      storageMode: STORAGE_MODE,
      s3Bucket: STORAGE_MODE === 's3' ? S3_BUCKET_NAME : null,
      region: AWS_REGION,
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    res.status(503).json({
      status: 'unhealthy',
      tier: 'backend',
      hostname: os.hostname(),
      db: 'disconnected',
      error: err.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Thông tin runtime phục vụ kiểm thử Load Balancing giữa các Instance/Task
router.get('/system/info', (req, res) => {
  const mem = process.memoryUsage();
  res.json({
    tier: 'backend',
    hostname: os.hostname(),
    platform: `${os.type()} ${os.arch()}`,
    cpuCount: os.cpus().length,
    loadAvg: os.loadavg().map((n) => Number(n.toFixed(2))),
    memoryUsedMB: Number((mem.rss / 1024 / 1024).toFixed(1)),
    uptimeSec: Math.round(process.uptime()),
    storageMode: STORAGE_MODE,
    s3Bucket: STORAGE_MODE === 's3' ? S3_BUCKET_NAME : 'local-disk',
    stressTestEnabled: process.env.ENABLE_STRESS_TEST !== 'false',
    timestamp: new Date().toISOString()
  });
});

// Tạo tải CPU giả lập (chạy ở tiến trình con để không chặn /api/health của ALB)
router.post('/system/stress', requireAdmin, (req, res) => {
  if (process.env.ENABLE_STRESS_TEST === 'false') {
    return res.status(403).json({ error: 'Tính năng giả lập tải CPU đang bị tắt.' });
  }
  const seconds = Math.min(Math.max(Number(req.body.seconds || 20), 5), 60);
  const workers = Math.min(Math.max(Number(req.body.workers || os.cpus().length || 2), 1), 4);

  const burnScript = `
    const end = Date.now() + ${seconds * 1000};
    let x = 0;
    while (Date.now() < end) {
      x += Math.sqrt(Math.random() * 99999);
    }
    process.exit(0);
  `;

  for (let i = 0; i < workers; i++) {
    const child = spawn(process.execPath, ['-e', burnScript], { stdio: 'ignore', detached: true });
    child.unref();
  }

  res.json({
    message: `Đã kích hoạt tải CPU giả lập trên node ${os.hostname()} với ${workers} luồng trong ${seconds} giây.`,
    hostname: os.hostname(),
    workers,
    seconds
  });
});

module.exports = router;
