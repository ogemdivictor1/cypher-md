'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function fail(message) {
  console.error('[android-entry] ' + message);
  throw new Error(message);
}

const payloadRoot = process.env.CYPHER_APP_ROOT;
const dataRoot = process.env.CYPHER_DATA_DIR;

if (!payloadRoot) fail('CYPHER_APP_ROOT is not set');
if (!dataRoot) fail('CYPHER_DATA_DIR is not set');

const entry = path.join(payloadRoot, 'src', 'server.js');
if (!fs.existsSync(entry)) fail('bot payload not found: ' + entry);

const tmpDir = process.env.CYPHER_TMP_DIR || path.join(dataRoot, 'tmp');
fs.mkdirSync(tmpDir, { recursive: true });
for (const dir of ['auth_info', 'logs', 'status_media']) {
  fs.mkdirSync(path.join(dataRoot, dir), { recursive: true });
}

const logFile = path.join(dataRoot, 'logs', 'runtime.log');
const LOG_MAX_BYTES = 5 * 1024 * 1024;
let logBytes = 0;
try { logBytes = fs.statSync(logFile).size; } catch (_) {}
function appendLog(level, parts) {
  try {
    const text = parts.map((p) => {
      if (p instanceof Error) return p.stack || p.message;
      if (typeof p === 'string') return p;
      try { return JSON.stringify(p); } catch (_) { return String(p); }
    }).join(' ');
    const line = new Date().toISOString() + ' ' + level + ' ' + text + '\n';
    fs.appendFileSync(logFile, line);
    logBytes += Buffer.byteLength(line);
    if (logBytes > LOG_MAX_BYTES) {
      try { fs.renameSync(logFile, logFile + '.1'); } catch (_) { try { fs.unlinkSync(logFile); } catch (_) {} }
      logBytes = 0;
    }
  } catch (_) {}
}
const stdLog = console.log.bind(console);
const stdWarn = console.warn.bind(console);
const stdErr = console.error.bind(console);
console.log = (...parts) => { stdLog(...parts); appendLog('INFO', parts); };
console.warn = (...parts) => { stdWarn(...parts); appendLog('WARN', parts); };
console.error = (...parts) => { stdErr(...parts); appendLog('ERROR', parts); };
process.on('uncaughtException', (err) => {
  if (err?.name === 'TypeError' && err?.message === 'terminated') {
    appendLog('WARN', ['[network] ignored transient fetch termination']);
    return;
  }
  appendLog('FATAL', [err]);
});
process.on('unhandledRejection', (err) => appendLog('REJECT', [err]));

process.env.NODE_ENV = process.env.NODE_ENV || 'production';
process.env.CYPHER_ANDROID = '1';
process.env.PORT = process.env.PORT || '10000';
process.env.HOST = process.env.HOST || '127.0.0.1';
process.env.YOUTUBE_WEBVIEW_PO_TOKEN = '1';
process.env.CYPHER_RUNTIME_BROWSER = 'android';
process.env.TMPDIR = tmpDir;
process.env.TMP = tmpDir;
process.env.TEMP = tmpDir;
process.env.HOME = dataRoot;

delete process.env.DATABASE_URL;
delete process.env.UPSTASH_REDIS_URL;
delete process.env.UPSTASH_REDIS_TOKEN;
delete process.env.ENABLE_WARP;
delete process.env.YT_DLP_ENABLED;
delete process.env.COOKIES_PATH;
delete process.env.YT_PROXY;

process.chdir(dataRoot);

console.log('[android-entry] cwd=' + process.cwd());
console.log('[android-entry] payload=' + payloadRoot);
console.log('[android-entry] tmpdir=' + os.tmpdir());
console.log('[android-entry] node=' + process.version);
console.log('[android-entry] mobile=' + (process.versions.mobile || 'none'));

require(entry);
