const jwt = require('jsonwebtoken');
const config = require('../config');
const { q } = require('../db');

function sign(payload) {
  return jwt.sign(payload, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
}

function readToken(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}

function verify(token) {
  try {
    return jwt.verify(token, config.jwtSecret);
  } catch {
    return null;
  }
}

function requireCustomer(req, res, next) {
  const payload = verify(readToken(req));
  if (!payload || payload.role !== 'customer') return res.status(401).json({ error: 'Please log in again' });
  const user = q.get('SELECT * FROM users WHERE id = ? AND is_active = 1', payload.sub);
  if (!user) return res.status(401).json({ error: 'Account not found' });
  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  const payload = verify(readToken(req));
  if (!payload || payload.role !== 'admin') return res.status(401).json({ error: 'Admin login required' });
  const admin = q.get('SELECT id, name, email FROM admins WHERE id = ?', payload.sub);
  if (!admin) return res.status(401).json({ error: 'Admin not found' });
  req.admin = admin;
  next();
}

module.exports = { sign, verify, requireCustomer, requireAdmin };
