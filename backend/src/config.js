const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const DATA_DIR = path.resolve(__dirname, '..', process.env.DATA_DIR || './data');

const config = {
  port: Number(process.env.PORT || 4000),
  env: process.env.NODE_ENV || 'development',
  corsOrigins: (process.env.CORS_ORIGINS || '*').split(',').map((s) => s.trim()).filter(Boolean),
  publicUrl: (process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 4000}`).replace(/\/$/, ''),
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '30d',
  dataDir: DATA_DIR,
  dbFile: path.join(DATA_DIR, 'freshmart.db'),
  uploadDir: path.join(DATA_DIR, 'uploads'),
  admin: {
    email: process.env.ADMIN_EMAIL || 'admin@freshmart.local',
    password: process.env.ADMIN_PASSWORD || 'Admin@123',
    name: process.env.ADMIN_NAME || 'Super Admin',
  },
  expoAccessToken: process.env.EXPO_ACCESS_TOKEN || '',
  timezone: 'Asia/Kolkata',
};

if (config.env === 'production' && config.jwtSecret === 'dev-only-secret-change-me') {
  console.error('FATAL: set JWT_SECRET in production');
  process.exit(1);
}

module.exports = config;
