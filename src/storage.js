// ── Unified storage abstraction ──
// Auto-detects backend from env vars:
//   UPSTASH_REDIS_URL + UPSTASH_REDIS_TOKEN → Upstash Redis
//   DATABASE_URL                             → PostgreSQL (Supabase, Neon, etc.)
//   (neither)                                → File-based (auth_info/ + vv_data_*.json)

function detectDbType() {
  if (process.env.UPSTASH_REDIS_URL && process.env.UPSTASH_REDIS_TOKEN) return 'upstash';
  if (process.env.DATABASE_URL) return 'postgres';
  return 'file';
}

const dbType = detectDbType();

let impl;
if (dbType === 'upstash') {
  const redis = require('./redis');
  impl = redis;
} else if (dbType === 'postgres') {
  const pg = require('./db');
  impl = pg;
}

async function initBackend() {
  if (dbType === 'upstash') {
    impl.initRedis(process.env.UPSTASH_REDIS_URL, process.env.UPSTASH_REDIS_TOKEN);
    console.log('[STORAGE] Upstash Redis');
  } else if (dbType === 'postgres') {
    impl.initDb(process.env.DATABASE_URL);
    try {
      await impl.setupTables();
      console.log('[STORAGE] PostgreSQL (DATABASE_URL)');
    } catch (err) {
      console.error('[STORAGE] DB init failed:', err.message);
    }
  } else {
    console.log('[STORAGE] file-based');
  }
}

function getType() {
  return dbType;
}

// The file auth backend issues Promise.all(...) over every key in one call,
// so a status send to thousands of recipients opens thousands of file handles
// at once (EMFILE / handle ramp). Chunk reads/writes to a small fixed size.
function makeBatchedFileKeyStore(keys, batchSize = 40) {
  const store = {
    get: async (type, ids) => {
      const out = {};
      for (let i = 0; i < ids.length; i += batchSize) {
        const part = await keys.get(type, ids.slice(i, i + batchSize));
        if (part) Object.assign(out, part);
      }
      return out;
    },
    set: async (data) => {
      const entries = [];
      for (const category in data) {
        for (const id in data[category]) entries.push([category, id, data[category][id]]);
      }
      for (let i = 0; i < entries.length; i += batchSize) {
        const chunk = {};
        for (const [category, id, value] of entries.slice(i, i + batchSize)) {
          if (!chunk[category]) chunk[category] = {};
          chunk[category][id] = value;
        }
        await keys.set(chunk);
      }
    }
  };
  if (typeof keys.clear === 'function') store.clear = () => keys.clear();
  return store;
}

async function useAuthState(phoneNumber) {
  if (dbType === 'upstash') return impl.useUpstashAuthState(phoneNumber);
  if (dbType === 'postgres') return impl.usePostgresAuthState(phoneNumber);
  const { useMultiFileAuthState, makeCacheableSignalKeyStore } = require('@lordmega/baileys');
  const path = require('path');
  const fs = require('fs');
  const authFolder = path.join(process.cwd(), 'auth_info', phoneNumber);
  if (!fs.existsSync(authFolder)) fs.mkdirSync(authFolder, { recursive: true });
  const result = await useMultiFileAuthState(authFolder);
  console.log('[TRACE] auth.file folder=' + authFolder);
  if (result?.state?.keys) {
    try {
      const silent = { trace() {}, debug() {}, info() {}, warn() {}, error() {}, child() { return this; } };
      const batched = makeBatchedFileKeyStore(result.state.keys, 40);
      result.state.keys = makeCacheableSignalKeyStore(batched, silent);
      console.log('[TRACE] auth.keys cacheable=on batch=40 folder=' + authFolder);
    } catch (err) {
      console.error('[TRACE] auth.keys cacheable=failed error=' + err.message);
    }
  }
  return result;
}

async function deleteAuthSession(phoneNumber) {
  if (dbType === 'upstash' || dbType === 'postgres') return impl.deleteAuthSession(phoneNumber);
  const path = require('path');
  const fs = require('fs');
  const folder = path.join(process.cwd(), 'auth_info', phoneNumber);
  fs.rmSync(folder, { recursive: true, force: true });
}

async function getStoredPhoneNumbers() {
  if (dbType === 'upstash' || dbType === 'postgres') return impl.getStoredPhoneNumbers();
  const path = require('path');
  const fs = require('fs');
  const authFolder = path.join(process.cwd(), 'auth_info');
  try {
    return fs.readdirSync(authFolder).filter(d => {
      try { return fs.existsSync(path.join(authFolder, d, 'creds.json')); }
      catch { return false; }
    });
  } catch { return []; }
}

async function loadBotState(phoneNumber) {
  if (dbType === 'upstash' || dbType === 'postgres') {
    const raw = await impl.loadBotState(phoneNumber);
    if (raw) return typeof raw === 'string' ? JSON.parse(raw) : raw;
    return null;
  }
  const path = require('path');
  const fs = require('fs');
  const file = path.join(process.cwd(), `vv_data_${phoneNumber.replace(/\D/g, '')}.json`);
  try {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch {}
  return null;
}

async function saveBotState(phoneNumber, data) {
  if (dbType === 'upstash' || dbType === 'postgres') return impl.saveBotState(phoneNumber, data);
  const path = require('path');
  const fs = require('fs');
  const file = path.join(process.cwd(), `vv_data_${phoneNumber.replace(/\D/g, '')}.json`);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}

async function deleteContactSession(phoneNumber, targetJid) {
  if (dbType === 'upstash') return impl.deleteContactSession(phoneNumber, targetJid);
  console.log(`[STORAGE] deleteContactSession not supported for ${dbType} (${targetJid})`);
  return 0;
}

async function cleanupStaleSessions(activeNumbers) {
  const set = new Set(activeNumbers);
  if (dbType === 'upstash') {
    let cursor = 0;
    do {
      const [next, keys] = await impl.getRedis().scan(cursor, { match: 'auth:creds:*', count: 100 });
      cursor = parseInt(next);
      for (const k of keys) {
        const num = k.replace('auth:creds:', '');
        if (!set.has(num)) {
          await impl.deleteAuthSession(num);
          console.log(`[STORAGE] cleaned stale upstash session: ${num}`);
        }
      }
    } while (cursor !== 0);
  } else if (dbType === 'postgres') {
    const stored = await impl.getStoredPhoneNumbers();
    for (const num of stored) {
      if (!set.has(num)) {
        await impl.deleteAuthSession(num);
        console.log(`[STORAGE] cleaned stale postgres session: ${num}`);
      }
    }
  }
}

module.exports = {
  initBackend,
  getType,
  useAuthState,
  deleteAuthSession,
  getStoredPhoneNumbers,
  loadBotState,
  saveBotState,
  deleteContactSession,
  cleanupStaleSessions,
};
