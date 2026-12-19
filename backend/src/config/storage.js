const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

const STORAGE_MODE = (process.env.STORAGE_MODE || 'local').toLowerCase();
const AWS_REGION = process.env.AWS_REGION || 'ap-southeast-1';
const S3_BUCKET_NAME = process.env.S3_BUCKET_NAME || '';
const LOCAL_UPLOAD_DIR = path.join(__dirname, '../../uploads');

if (!fs.existsSync(LOCAL_UPLOAD_DIR)) {
  fs.mkdirSync(LOCAL_UPLOAD_DIR, { recursive: true });
}

let s3Client = null;
if (STORAGE_MODE === 's3') {
  // AWS SDK v3 tự động dùng IAM Role trên EC2 Instance Profile hoặc ECS Task Role (không cần Access Key cứng)
  s3Client = new S3Client({ region: AWS_REGION });
  console.log(`[Storage] Đang dùng Amazon S3 (Bucket: ${S3_BUCKET_NAME}, Region: ${AWS_REGION})`);
} else {
  console.log(`[Storage] Đang dùng chế độ lưu trữ cục bộ (Local): ${LOCAL_UPLOAD_DIR}`);
}

function sanitizeFilename(name) {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_');
}

async function uploadFile(file, applicationCode) {
  const safeName = sanitizeFilename(file.originalname || 'document');
  const uniqueName = `${uuidv4()}-${safeName}`;

  if (STORAGE_MODE === 's3') {
    if (!S3_BUCKET_NAME) {
      throw new Error('Thiếu biến môi trường S3_BUCKET_NAME khi chạy ở chế độ STORAGE_MODE=s3');
    }
    const key = `ho-so/${applicationCode}/${uniqueName}`;
    await s3Client.send(new PutObjectCommand({
      Bucket: S3_BUCKET_NAME,
      Key: key,
      Body: file.buffer,
      ContentType: file.mimetype
    }));
    return { storageKey: key, provider: 's3' };
  }

  const appDir = path.join(LOCAL_UPLOAD_DIR, applicationCode);
  if (!fs.existsSync(appDir)) {
    fs.mkdirSync(appDir, { recursive: true });
  }
  const relKey = `${applicationCode}/${uniqueName}`;
  const fullPath = path.join(LOCAL_UPLOAD_DIR, relKey);
  fs.writeFileSync(fullPath, file.buffer);
  return { storageKey: relKey, provider: 'local' };
}

async function getDownloadUrl(doc) {
  if (doc.storage_provider === 's3') {
    const client = s3Client || new S3Client({ region: AWS_REGION });
    const command = new GetObjectCommand({
      Bucket: S3_BUCKET_NAME,
      Key: doc.storage_key,
      ResponseContentDisposition: `inline; filename="${sanitizeFilename(doc.original_name)}"`
    });
    // Presigned URL có hiệu lực 15 phút giúp giữ S3 Bucket hoàn toàn private (Block Public Access)
    const url = await getSignedUrl(client, command, { expiresIn: 900 });
    return { url, expiresIn: 900, provider: 's3' };
  }
  return { url: `/uploads/${doc.storage_key}`, expiresIn: null, provider: 'local' };
}

async function deleteStoredFile(doc) {
  try {
    if (doc.storage_provider === 's3' && S3_BUCKET_NAME) {
      const client = s3Client || new S3Client({ region: AWS_REGION });
      await client.send(new DeleteObjectCommand({
        Bucket: S3_BUCKET_NAME,
        Key: doc.storage_key
      }));
    } else if (doc.storage_provider === 'local') {
      const fullPath = path.join(LOCAL_UPLOAD_DIR, doc.storage_key);
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
    }
  } catch (err) {
    console.error('[Storage] Lỗi khi xóa tệp lưu trữ:', err.message);
  }
}

module.exports = {
  STORAGE_MODE,
  S3_BUCKET_NAME,
  AWS_REGION,
  LOCAL_UPLOAD_DIR,
  uploadFile,
  getDownloadUrl,
  deleteStoredFile
};
