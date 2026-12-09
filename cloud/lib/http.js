export function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('content-length', Buffer.byteLength(body));
  res.end(body);
}

export function ok(res, payload = {}) {
  sendJson(res, 200, { ok: true, ...payload });
}

export function fail(res, status, code, message, extra = {}) {
  sendJson(res, status, { ok: false, error: { code, message, ...extra } });
}

export function methodNotAllowed(res, allowed) {
  res.setHeader('allow', allowed.join(', '));
  fail(res, 405, 'METHOD_NOT_ALLOWED', `Use ${allowed.join(' or ')}.`);
}

export function requireMethod(req, res, allowed) {
  if (allowed.includes(req.method)) return true;
  methodNotAllowed(res, allowed);
  return false;
}

function normalizeBody(body) {
  if (body === undefined || body === null) return null;
  if (Buffer.isBuffer(body)) return body.toString('utf8');
  if (typeof body === 'string') return body;
  return body;
}

export async function readRawBody(req) {
  const existing = normalizeBody(req.body);
  if (typeof existing === 'string') return existing;
  if (existing && typeof existing === 'object') return JSON.stringify(existing);
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export async function readJson(req) {
  const existing = normalizeBody(req.body);
  if (existing && typeof existing === 'object') return existing;
  const raw = typeof existing === 'string' ? existing : await readRawBody(req);
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('Invalid JSON body');
  }
}

export function header(req, name) {
  const value = req.headers?.[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

export function query(req, name, fallback = '') {
  const value = req.query?.[name];
  if (Array.isArray(value)) return value[0] || fallback;
  return value === undefined ? fallback : value;
}

export function bearerToken(req) {
  const value = header(req, 'authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(value.trim());
  return match ? match[1] : '';
}

export function safeString(value, max = 300) {
  return String(value === undefined || value === null ? '' : value).trim().slice(0, max);
}

export function isEmail(value) {
  const text = safeString(value, 320).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);
}

export function clientIp(req) {
  const forwarded = header(req, 'x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return header(req, 'x-real-ip') || req.socket?.remoteAddress || '';
}

export async function handle(res, fn) {
  try {
    await fn();
  } catch (err) {
    const status = Number(err?.status) || 500;
    const code = err?.code || 'INTERNAL';
    const message = status >= 500 && process.env.NODE_ENV === 'production'
      ? 'Internal server error'
      : (err?.message || 'Internal server error');
    if (status >= 500) {
      console.error(`[CLOUD] unhandled error code=${code} status=${status} message=${err?.message || err} stack=${err?.stack || '<none>'}`);
    }
    if (!res.headersSent) fail(res, status, code, message, err?.extra || {});
    else res.end();
  }
}

export class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export const badRequest = (message, extra) => new HttpError(400, 'BAD_REQUEST', message, extra);
export const unauthorized = (message = 'Sign in required', extra) => new HttpError(401, 'UNAUTHORIZED', message, extra);
export const forbidden = (message = 'Not allowed', extra) => new HttpError(403, 'FORBIDDEN', message, extra);
export const notFound = (message = 'Not found', extra) => new HttpError(404, 'NOT_FOUND', message, extra);
export const conflict = (code, message, extra) => new HttpError(409, code, message, extra);
