import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadEnv } from './scripts/_env.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const publicDir = join(root, 'public');
loadEnv(root);

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const API = {
  '/api/config': 'config.js',
  '/api/health': 'health.js',
  '/api/session': 'session.js',
  '/api/me': 'me.js',
  '/api/heartbeat': 'heartbeat.js',
  '/api/paystack-init': 'paystack-init.js',
  '/api/paystack-webhook': 'paystack-webhook.js',
  '/api/update': 'update.js',
  '/api/download': 'download.js',
  '/api/admin': 'admin.js'
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function runApi(req, res, pathname, url) {
  const file = API[pathname];
  if (!file) {
    res.statusCode = 404;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ ok: false, error: { code: 'NOT_FOUND', message: `No API route ${pathname}` } }));
    return;
  }
  const raw = await readBody(req);
  req.body = raw;
  req.query = Object.fromEntries(url.searchParams.entries());
  if (!req.headers['content-type'] && raw) req.headers['content-type'] = 'application/json';
  const mod = await import(pathToFileURL(join(root, 'api', file)).href);
  await mod.default(req, res);
}

async function serveStatic(res, pathname) {
  let filePath = pathname === '/' ? '/index.html' : pathname;
  if (!extname(filePath)) filePath += '.html';
  const target = normalize(join(publicDir, filePath));
  if (target !== publicDir && !target.startsWith(publicDir + sep)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }
  try {
    const data = await readFile(target);
    res.statusCode = 200;
    res.setHeader('content-type', MIME[extname(target).toLowerCase()] || 'application/octet-stream');
    res.end(data);
  } catch {
    res.statusCode = 404;
    res.setHeader('content-type', 'text/plain; charset=utf-8');
    res.end(`Not found: ${pathname}`);
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(url.pathname);
  res.on('finish', () => console.log(`[DEV] ${req.method} ${pathname} -> ${res.statusCode}`));
  try {
    if (pathname.startsWith('/api/')) {
      await runApi(req, res, pathname, url);
      return;
    }
    await serveStatic(res, pathname);
  } catch (err) {
    console.error(`[DEV] ${req.method} ${pathname} error=${err?.message || err}`);
    console.error(err?.stack || '');
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ ok: false, error: { code: 'DEV_ERROR', message: err?.message || 'Dev server error' } }));
    } else {
      res.end();
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[DEV] CYPHER MD cloud dev server`);
  console.log(`[DEV] http://localhost:${PORT}`);
  console.log(`[DEV] firebaseWeb=${Boolean(process.env.FIREBASE_WEB_API_KEY)} firebaseAdmin=${Boolean(process.env.FIREBASE_PRIVATE_KEY)} paystack=${Boolean(process.env.PAYSTACK_SECRET_KEY)}`);
});
