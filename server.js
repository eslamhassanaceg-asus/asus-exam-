'use strict';
/* ASUS exam platform, Postgres edition.
   Env: DATABASE_URL (required), PORT, ADMIN_USER, ADMIN_PASSWORD, SEED_ADMIN_PASSWORD */
const http = require('http');
const fs = require('fs');
const path = require('path');
const store = require('./store.js');

const PORT = Number(process.env.PORT || 8080);
const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json; charset=utf-8' };

let core = null;

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 200000) req.destroy(); });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { resolve({}); }
    });
  });
}
function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function send(res, status, data, headers) {
  const body = JSON.stringify(data);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
  }, headers || {}));
  res.end(body);
}
function serveFile(res, file) {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

async function bootstrap() {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is not set. Add the Postgres connection string (Neon) to the environment.');
    process.exit(1);
  }
  await store.init();
  global.__SEED_QUESTIONS__ = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed-questions.json'), 'utf8'));
  core = require('./core.js');
  // First run: the owner account comes from the environment, not from a file.
  const admins = core.L.S.admins;
  if (process.env.ADMIN_PASSWORD) {
    const owner = admins.find((a) => a.role === 'owner') || admins[0];
    if (owner) {
      owner.username = String(process.env.ADMIN_USER || 'admin').toLowerCase();
      owner.salt = core.L.hex(8);
      owner.pass = core.L.hash(owner.salt + String(process.env.ADMIN_PASSWORD));
      owner.session = null;
      store.queueSave();
      console.log('[boot] owner account set from environment: ' + owner.username);
    }
  } else if (admins.length) {
    console.log('[boot] WARNING: no ADMIN_PASSWORD set; the owner password is still the first-run default.');
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  const p = url.pathname;
  try {
    if (p === '/healthz') return send(res, 200, { ok: true, db: true });
    if (p.startsWith('/api/')) {
      if (p === '/api/admin/export.csv') {
        store.state.session = cookies(req).sid || null;
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="results.csv"',
          'Cache-Control': 'no-store',
        });
        return res.end(core.csv());
      }
      const body = req.method === 'GET' || req.method === 'HEAD' ? {} : await readBody(req);
      store.state.session = cookies(req).sid || null;
      store.state.outSession = null;
      const out = core.handle(req.method, p, url.searchParams, body) || { status: 404, data: { error: 'not_found' } };
      const headers = {};
      const outSession = store.state.outSession;
      if (outSession !== null) {
        headers['Set-Cookie'] = outSession
          ? 'sid=' + outSession + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200'
          : 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
      }
      return send(res, out.status, out.data, headers);
    }
    if (p === '/' || p === '/index.html') return serveFile(res, path.join(PUBLIC, 'exam.html'));
    if (p === '/admin' || p === '/admin/' || p === '/admin.html') return serveFile(res, path.join(PUBLIC, 'admin.html'));
    if (/^\/[A-Za-z0-9._-]+$/.test(p)) return serveFile(res, path.join(PUBLIC, p.slice(1)));
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  } catch (err) {
    console.error('[error]', err && err.stack ? err.stack : err);
    if (!res.headersSent) send(res, 500, { error: 'server_error' });
  }
});

bootstrap().then(() => {
  server.listen(PORT, '0.0.0.0', () => {
    console.log('ASUS exam platform (Postgres) on port ' + PORT);
    console.log('  Examinee: /   Admin: /admin');
  });
}).catch((err) => {
  console.error('Boot failed:', err.message);
  process.exit(1);
});
