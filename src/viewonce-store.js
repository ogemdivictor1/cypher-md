'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = process.env.CYPHER_DATA_DIR
  ? path.join(process.env.CYPHER_DATA_DIR, 'viewonce_media')
  : path.join(__dirname, '..', 'viewonce_media');

const TTL_HOURS = Math.max(1, Number(process.env.VVO_TTL_HOURS) || 24);
const TTL_MS = TTL_HOURS * 60 * 60 * 1000;
const MAX_BYTES = Math.max(1, Number(process.env.VVO_MAX_MB) || 500) * 1024 * 1024;
const MAX_COUNT = Math.max(1, Number(process.env.VVO_MAX_COUNT) || 2000);
const SWEEP_MINUTES = Math.max(1, Number(process.env.VVO_SWEEP_MINUTES) || 10);

function digitsOf(value) {
  return String(value || '').replace(/\D/g, '');
}

function safeId(id) {
  return String(id || '').replace(/[^A-Za-z0-9_-]/g, '_');
}

function openViewOnceStore(phoneNumber) {
  const dir = path.join(ROOT, digitsOf(phoneNumber));
  const index = new Map();
  let totalBytes = 0;
  let ready = false;

  const binPath = (id) => path.join(dir, safeId(id) + '.bin');
  const metaPath = (id) => path.join(dir, safeId(id) + '.json');

  function removeEntry(id) {
    const meta = index.get(id);
    if (!meta) return;
    index.delete(id);
    totalBytes = Math.max(0, totalBytes - (meta.size || 0));
    for (const p of [binPath(id), metaPath(id)]) {
      try { fs.unlinkSync(p); } catch (_) {}
    }
  }

  function prune() {
    const now = Date.now();
    for (const [id, meta] of [...index.entries()]) {
      if (!meta.receivedAt || now - meta.receivedAt > TTL_MS) removeEntry(id);
    }
    while (totalBytes > MAX_BYTES || index.size > MAX_COUNT) {
      let oldestId = null;
      let oldestAt = Infinity;
      for (const [id, meta] of index) {
        const at = meta.receivedAt || 0;
        if (at < oldestAt) { oldestAt = at; oldestId = id; }
      }
      if (!oldestId) break;
      removeEntry(oldestId);
    }
  }

  function ensure() {
    if (ready) return;
    ready = true;
    try {
      fs.mkdirSync(dir, { recursive: true });
      for (const name of fs.readdirSync(dir)) {
        if (!name.endsWith('.json')) continue;
        try {
          const meta = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
          if (!meta?.id) continue;
          const bin = binPath(meta.id);
          if (!fs.existsSync(bin)) {
            try { fs.unlinkSync(path.join(dir, name)); } catch (_) {}
            continue;
          }
          meta.size = fs.statSync(bin).size;
          index.set(meta.id, meta);
          totalBytes += meta.size;
        } catch (_) {}
      }
    } catch (err) {
      console.warn('[VVO] store.load.failed:', err.message);
    }
    prune();
  }

  function has(id) {
    ensure();
    const meta = index.get(id);
    if (!meta) return false;
    if (Date.now() - (meta.receivedAt || 0) > TTL_MS) { removeEntry(id); return false; }
    return fs.existsSync(binPath(id));
  }

  function get(id) {
    ensure();
    const meta = index.get(id);
    if (!meta) return null;
    if (Date.now() - (meta.receivedAt || 0) > TTL_MS) { removeEntry(id); return null; }
    try {
      const buffer = fs.readFileSync(binPath(id));
      return { ...meta, buffer };
    } catch (_) {
      removeEntry(id);
      return null;
    }
  }

  function save(id, meta, buffer) {
    ensure();
    if (!id || !buffer?.length) return null;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const record = { id, receivedAt: Date.now(), ...meta, size: buffer.length };
      fs.writeFileSync(binPath(id), buffer);
      fs.writeFileSync(metaPath(id), JSON.stringify(record));
      const prev = index.get(id);
      if (prev) totalBytes -= prev.size || 0;
      index.set(id, record);
      totalBytes += buffer.length;
      prune();
      return record;
    } catch (err) {
      console.warn('[VVO] store.save.failed:', err.message);
      return null;
    }
  }

  function stats() {
    ensure();
    return { count: index.size, bytes: totalBytes, dir, ttlHours: TTL_HOURS, sweepMinutes: SWEEP_MINUTES };
  }

  let sweepTimer = null;
  function startSweep() {
    if (sweepTimer) return;
    sweepTimer = setInterval(() => {
      try { ensure(); prune(); } catch (_) {}
    }, SWEEP_MINUTES * 60 * 1000);
    if (sweepTimer.unref) sweepTimer.unref();
  }

  startSweep();

  return { has, get, save, prune, stats, dir, ttlHours: TTL_HOURS, sweepMinutes: SWEEP_MINUTES };
}

module.exports = { openViewOnceStore };
