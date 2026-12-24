const http = require('http');
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { Server } = require('socket.io');
const config = require('./config');
require('./db');
const { verify } = require('./middleware/auth');
const { errorHandler } = require('./lib/http');
const { setIO } = require('./lib/notify');

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' }, contentSecurityPolicy: false }));
const corsOptions = {
  origin: config.corsOrigins.includes('*') ? true : config.corsOrigins,
  credentials: true,
};
app.use(cors(corsOptions));
// gzip JSON and the dashboard's JS/CSS: product lists shrink ~5-8x over mobile data.
app.use(require('compression')());
app.use(express.json({ limit: '1mb' }));
app.use('/api', require('./lib/imageUrls'));

app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));
// Uploaded file names are random and never reused, so phones and browsers may keep them for a year.
app.use('/uploads', express.static(config.uploadDir, { maxAge: '365d', immutable: true }));
// Public pages linked from the store listings: /privacy and /account-deletion
app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));
app.use('/api/auth', require('./routes/auth'));
app.use('/api', require('./routes/catalog'));
app.use('/api/orders', require('./routes/orders'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Optionally serve the built admin dashboard from the same server (single deployment).
const adminDist = path.resolve(__dirname, '..', '..', 'admin', 'dist');
if (fs.existsSync(path.join(adminDist, 'index.html'))) {
  // Vite puts a content hash in asset file names, so they can be cached for a year.
  app.use('/assets', express.static(path.join(adminDist, 'assets'), { maxAge: '365d', immutable: true }));
  app.use(express.static(adminDist));
  app.get(/^\/(?!api|uploads|socket\.io).*/, (req, res) => res.sendFile(path.join(adminDist, 'index.html')));
}

app.use(errorHandler);

const server = http.createServer(app);
const io = new Server(server, { cors: corsOptions });
io.use((socket, next) => {
  const payload = verify(socket.handshake.auth && socket.handshake.auth.token);
  if (!payload) return next(new Error('unauthorised'));
  socket.data.user = payload;
  next();
});
io.on('connection', (socket) => {
  const { role, sub } = socket.data.user;
  if (role === 'admin') {
    const admin = require('./db').q.get('SELECT role, branch_id FROM admins WHERE id = ?', sub);
    if (!admin) return socket.disconnect(true);
    // Super Admins hear every branch, a branch manager only their branch, a delivery partner only their own deliveries.
    socket.join(`staff:${sub}`);
    if (admin.role === 'SUPER_ADMIN') socket.join('admins:all');
    else if (admin.role === 'BRANCH_MANAGER') socket.join(`branch:${admin.branch_id}`);
  }
  if (role === 'customer') socket.join([`user:${sub}`, 'customers']); // 'customers' hear about stock changes
});
setIO(io);

server.listen(config.port, () => {
  console.log(`Mohana Mart API listening on http://localhost:${config.port} (${config.env})`);
});

module.exports = { app, server };
