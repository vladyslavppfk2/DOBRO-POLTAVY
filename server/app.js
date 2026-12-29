/*
 * HTTP-сервер: віддає сторінку з папки public і живі дані.
 *   GET  /api/events  — акції, стан джерел і час оновлення (застарілі дані починають оновлюватися у фоні)
 *   POST /api/refresh — зібрати заново зараз
 *   GET  /api/check   — записи, схожі на акції, але відхилені, і причина: чому новини немає на сторінці
 */
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const PUBLIC = path.join(__dirname, '..', 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon'
};
// Тексти приходять із чужих сайтів, тому сторінці дозволено виконувати лише власні скрипти
const SECURITY = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
    "font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://api.open-meteo.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin'
};

function send(res, status, body, type = TYPES['.json']) {
  res.writeHead(status, { ...SECURITY, 'content-type': type, 'cache-control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function sendFile(res, pathname) {
  let name;
  try { name = decodeURIComponent(pathname); } catch { return send(res, 400, { error: 'Неправильна адреса' }); }
  const file = path.normalize(path.join(PUBLIC, name.endsWith('/') ? `${name}index.html` : name));
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 404, { error: 'Не знайдено' }); // вихід за межі public
  try {
    return send(res, 200, await fs.promises.readFile(file), TYPES[path.extname(file)] || 'application/octet-stream');
  } catch {
    return send(res, 404, { error: 'Не знайдено' });
  }
}

function createServer(aggregator) {
  return http.createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname === '/api/events' && req.method === 'GET') {
      aggregator.refresh();
      return send(res, 200, aggregator.snapshot());
    }
    if (pathname === '/api/refresh' && req.method === 'POST') {
      const started = aggregator.refresh({ force: true }) !== null;
      return send(res, started ? 202 : 200, { started, ...aggregator.snapshot() });
    }
    if (pathname === '/api/check' && req.method === 'GET') return send(res, 200, aggregator.rejected());
    if (pathname.startsWith('/api/')) return send(res, 404, { error: 'Не знайдено' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Метод не підтримується' });
    return sendFile(res, pathname);
  });
}

module.exports = { createServer };
