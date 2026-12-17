import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import { v2 as cloudinary } from 'cloudinary';
import { requireMerchantOrAdmin } from '../middleware/auth';

const router = Router();

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const BLOCKED_EXTENSIONS = new Set(['.exe', '.bat', '.cmd', '.sh', '.msi', '.ps1', '.vbs', '.dll']);

// > Konfigurasi Multer dengan Batas Ukuran 10MB untuk Gambar & Dokumen
const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (BLOCKED_EXTENSIONS.has(ext)) {
      return cb(new Error('Tipe file executable tidak diizinkan demi keamanan.'));
    }
    cb(null, true);
  },
});

// > Bungkus Multer Agar Error Ukuran/Tipe File Mengembalikan JSON yang Jelas (Wajib Login Merchant/Admin)
router.post('/', requireMerchantOrAdmin, (req, res, next) => {
  upload.single('file')(req, res, (err: any) => {
    if (err) {
      const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Ukuran file melebihi batas maksimal 10MB.'
          : err.message || 'File tidak valid.';
      return res.status(status).json({ error: message });
    }
    next();
  });
}, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file provided' });
    }

    const b64 = Buffer.from(req.file.buffer).toString('base64');
    const dataURI = 'data:' + req.file.mimetype + ';base64,' + b64;

    const folder = req.body?.folder || 'kitapay_promosi';
    // > Gunakan resource_type: 'auto' agar Mendukung Gambar maupun Dokumen (PDF, DOCX, XLSX, TXT, ZIP)
    const result = await cloudinary.uploader.upload(dataURI, {
      folder,
      resource_type: 'auto',
      use_filename: true,
      unique_filename: true,
    });

    res.status(200).json({
      secure_url: result.secure_url,
      resource_type: result.resource_type,
      original_name: req.file.originalname,
      mime_type: req.file.mimetype,
      size: req.file.size,
    });
  } catch (err: any) {
    console.error('Cloudinary upload error:', err);
    res.status(500).json({ error: 'Upload failed', details: err.message });
  }
});

export default router;
