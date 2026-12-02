const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../config/env');
const { AppError } = require('./errors');

const dir = path.join(config.uploadDir, 'avatars');
fs.mkdirSync(dir, { recursive: true });
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

const upload = multer({
  storage: multer.diskStorage({
    destination: dir,
    filename: (req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + (EXT[file.mimetype] || '.bin')),
  }),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => (EXT[file.mimetype] ? cb(null, true) : cb(new AppError(400, 'Only JPG, PNG or WebP images are allowed'))),
});

// Verify the real file signature, since mimetype is client supplied.
function verifyImage(file) {
  const b = fs.readFileSync(file.path).subarray(0, 12);
  const ok = (b[0] === 0xff && b[1] === 0xd8) || b.subarray(1, 4).toString() === 'PNG' || (b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP');
  if (!ok) { fs.unlinkSync(file.path); throw new AppError(400, 'Uploaded file is not a valid image'); }
}
module.exports = { avatarUpload: upload.single('avatar'), verifyImage, avatarDir: dir };
