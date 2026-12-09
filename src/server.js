require('dotenv').config();
process.env.YOUTUBE_WEBVIEW_PO_TOKEN = process.env.YOUTUBE_WEBVIEW_PO_TOKEN || '1';
process.on('unhandledRejection', (err) => {
  const msg = err?.message || String(err);
  const code = err?.code || err?.cause?.code;
  if (msg === 'terminated' || code === 'ECONNRESET' || code === 'UND_ERR_SOCKET') {
    console.error('[SRV] unhandledRejection ignored', { message: msg, code, cause: err?.cause?.message, stack: err?.stack });
    return;
  }
  console.error('[SRV] unhandledRejection', err?.stack || err);
});
process.on('uncaughtException', (err) => {
  const msg = err?.message || String(err);
  const code = err?.code || err?.cause?.code;
  if (msg === 'terminated' || code === 'ECONNRESET' || code === 'UND_ERR_SOCKET') {
    console.error('[SRV] uncaughtException ignored', { message: msg, code, cause: err?.cause?.message, stack: err?.stack });
    return;
  }
  console.error('[SRV] uncaughtException', err?.stack || err);
});
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const crypto = require('crypto');
const { startBot, cancelFormerSession, revokePostedStatusesBeforeUnpair, forgetNumberData, connections = new Map(), sessions = new Map(), startTime, isConnecting, healthSummary, shutdownConnections, runHealthProbe } = require('./bot');
const { pairWithWhiskey } = require('./pair');
const youtube = require('./youtube');
const fs = require('fs');

const SESSION_SLOTS_FILE = path.join(process.cwd(), 'allowed_numbers.json');
const INSTANCE_LOCK_FILE = path.join(process.cwd(), 'runtime.lock');
const MAX_CONNECTED_NUMBERS = 2;

function acquireInstanceLock() {
  const pid = process.pid;
  const writeLock = () => {
    const fd = fs.openSync(INSTANCE_LOCK_FILE, 'wx');
    fs.writeSync(fd, String(pid));
    fs.closeSync(fd);
  };
  try {
    writeLock();
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    let existing = 0;
    try { existing = parseInt(fs.readFileSync(INSTANCE_LOCK_FILE, 'utf8').trim(), 10); } catch (_) {}
    if (existing && existing !== pid) {
      let alive = false;
      try { process.kill(existing, 0); alive = true; } catch (_) {}
      if (alive) {
        console.error(`[SRV] another CYPHER MD instance is already running pid=${existing}; refusing to start a second session`);
        process.exit(1);
      }
    }
    try { fs.unlinkSync(INSTANCE_LOCK_FILE); } catch (_) {}
    writeLock();
  }
  const release = () => {
    try {
      if (fs.readFileSync(INSTANCE_LOCK_FILE, 'utf8').trim() === String(pid)) fs.unlinkSync(INSTANCE_LOCK_FILE);
    } catch (_) {}
  };
  process.once('exit', release);
}
const DEFAULT_ACCOUNT_TYPE = 'normal';
const SESSION_SILENCE_MS = 3 * 60 * 1000;
const pendingPairings = new Map();
const pendingPairingPromises = new Map();
const pairSlots = new Set();
const pairCompletions = new Set();
let io;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A Baileys socket's `user` is a getter over stored creds (`creds.me`), so it is
// truthy even when the socket never opened or silently died. Only treat a session
// as live when the socket reports OPEN and we've seen activity recently.
function isSessionLive(conn, now = Date.now()) {
  if (!conn || !conn.user) return false;
  const ready = conn.ws?.readyState;
  if (typeof ready === 'number' && ready !== 1) return false;
  const h = conn.health;
  const lastActivity = Math.max(h?.connectedAt || 0, h?.lastFrameAt || 0, h?.lastUpsertAt || 0, conn.createdAt || 0);
  if (lastActivity && now - lastActivity > SESSION_SILENCE_MS) return false;
  return true;
}

function normalizeNumber(value) {
  return String(value || '').replace(/\D/g, '');
}

function normalizeAccountType(value) {
  return String(value || '').toLowerCase() === 'business' ? 'business' : DEFAULT_ACCOUNT_TYPE;
}

function normalizeSlot(entry) {
  const number = normalizeNumber(typeof entry === 'string' ? entry : entry?.number);
  if (!number) return null;
  return {
    number,
    accountType: normalizeAccountType(typeof entry === 'string' ? DEFAULT_ACCOUNT_TYPE : entry?.accountType),
  };
}

function loadSessionRecords() {
  try {
    if (!fs.existsSync(SESSION_SLOTS_FILE)) return [];
    const data = JSON.parse(fs.readFileSync(SESSION_SLOTS_FILE, 'utf-8'));
    if (!Array.isArray(data)) return [];
    const records = new Map();
    for (const entry of data) {
      const slot = normalizeSlot(entry);
      if (slot && !records.has(slot.number)) records.set(slot.number, slot);
    }
    return [...records.values()].slice(-MAX_CONNECTED_NUMBERS);
  } catch (e) {
    console.error('[SRV] Failed to load session slots:', e.message);
    return [];
  }
}

function saveSessionRecords(records) {
  try {
    const unique = new Map();
    for (const entry of records || []) {
      const slot = normalizeSlot(entry);
      if (slot && !unique.has(slot.number)) unique.set(slot.number, slot);
    }
    const slots = [...unique.values()].slice(-MAX_CONNECTED_NUMBERS);
    fs.writeFileSync(SESSION_SLOTS_FILE, JSON.stringify(slots, null, 2));
    return slots;
  } catch (e) {
    console.error('[SRV] Failed to save session slots:', e.message);
    return [];
  }
}

function loadSessionSlots() {
  return loadSessionRecords().map(record => record.number);
}

function saveSessionSlots(numbers) {
  const existing = new Map(loadSessionRecords().map(record => [record.number, record.accountType]));
  return saveSessionRecords((numbers || []).map(number => ({
    number,
    accountType: existing.get(normalizeNumber(number)) || DEFAULT_ACCOUNT_TYPE,
  }))).map(record => record.number);
}

function getSessionAccountType(number) {
  const clean = normalizeNumber(number);
  return loadSessionRecords().find(record => record.number === clean)?.accountType || DEFAULT_ACCOUNT_TYPE;
}

function setSessionAccountType(number, accountType) {
  const clean = normalizeNumber(number);
  if (!clean) return DEFAULT_ACCOUNT_TYPE;
  const records = loadSessionRecords();
  const type = normalizeAccountType(accountType);
  const existing = records.find(record => record.number === clean);
  if (existing) existing.accountType = type;
  else records.push({ number: clean, accountType: type });
  saveSessionRecords(records);
  return type;
}

function removeSessionSlot(number) {
  const clean = normalizeNumber(number);
  return saveSessionRecords(loadSessionRecords().filter(record => record.number !== clean)).map(record => record.number);
}

function occupiedNumbers(excludeNumber = '') {
  const numbers = new Set();
  for (const [num, conn] of connections) {
    if (isSessionLive(conn)) numbers.add(num);
  }
  for (const num of isConnecting.keys()) numbers.add(num);
  for (const num of pendingPairings.keys()) numbers.add(num);
  for (const num of pendingPairingPromises.keys()) numbers.add(num);
  for (const num of pairSlots) numbers.add(num);
  if (excludeNumber) numbers.delete(excludeNumber);
  return numbers;
}

function buildConnectionState() {
  const accountTypes = new Map(loadSessionRecords().map(record => [record.number, record.accountType]));
  const allNumbers = new Set([...occupiedNumbers(), ...connections.keys()]);
  const numbers = [...allNumbers].map(num => {
    const conn = connections.get(num);
    const connected = isSessionLive(conn);
    const connecting = !connected && (isConnecting.has(num) || pendingPairingPromises.has(num));
    const pairing = !connected && (pairSlots.has(num) || pendingPairings.has(num));
    const health = connected ? healthSummary(conn) : null;
    let state = 'inactive';
    if (connected) {
      if (health?.state === 'repair') state = 'repair';
      else if (health?.state === 'stale') state = 'stale';
      else state = 'active';
    } else if (pairing) state = 'pairing';
    else if (connecting) state = 'connecting';
    return { number: num, accountType: accountTypes.get(num) || DEFAULT_ACCOUNT_TYPE, connected, state, health };
  });
  return {
    max: MAX_CONNECTED_NUMBERS,
    numbers,
    connected: numbers.filter(entry => entry.connected).map(entry => entry.number),
    connecting: numbers.filter(entry => entry.state === 'connecting').map(entry => entry.number),
    pairing: numbers.filter(entry => entry.state === 'pairing').map(entry => entry.number),
  };
}

function emitConnectionState() {
  if (io) io.emit('connection-state', buildConnectionState());
}

async function completePairing(cleanNumber, pending, socket) {
  if (pairCompletions.has(cleanNumber)) return false;
  pairCompletions.add(cleanNumber);
  const accountType = getSessionAccountType(cleanNumber);
  try {
    console.log('[SRV] auto-link check phone=' + cleanNumber + ' type=' + accountType + ' registered=' + !!pending.state.creds.registered + ' me=' + (pending.state.creds.me?.id || 'none'));
    const deadline = Date.now() + 120000;
    while (!pending.state.creds.registered && Date.now() < deadline) {
      await sleep(500);
    }
    if (!pending.state.creds.registered || !pending.state.creds.me?.id) {
      const err = new Error('Code not accepted yet. Request a fresh code and enter it in WhatsApp.');
      err.userMessage = err.message;
      throw err;
    }
    console.log('[TRACE] server.confirm phone=' + cleanNumber + ' type=' + accountType + ' registered=' + !!pending.state.creds.registered + ' me=' + (pending.state.creds.me?.id || 'none'));
    await startBot(cleanNumber, socket, storage.getType(), pending.state, pending.saveCreds, accountType);
    console.log('[TRACE] server.started phone=' + cleanNumber + ' type=' + accountType + ' auto=true');
    pairSlots.delete(cleanNumber);
    pendingPairings.delete(cleanNumber);
    emitConnectionState();
    socket.emit('bot-started', 'Bot started successfully');
    return true;
  } catch (error) {
    console.error('[SRV] auto-link failed phone=' + cleanNumber + ' type=' + accountType + ' error=' + error.message);
    if (error.stack) console.error(error.stack);
    pairSlots.delete(cleanNumber);
    pendingPairings.delete(cleanNumber);
    removeSessionSlot(cleanNumber);
    emitConnectionState();
    socket.emit('error', error.userMessage || ('Linking failed: ' + error.message));
    return false;
  } finally {
    pairCompletions.delete(cleanNumber);
  }
}

async function startPairingSession(cleanNumber, accountType, socket) {
  pairSlots.add(cleanNumber);
  setSessionAccountType(cleanNumber, accountType);
  pendingPairings.delete(cleanNumber);
  pairCompletions.delete(cleanNumber);
  socket.emit('pairing-started', cleanNumber);
  emitConnectionState();

  if (connections.has(cleanNumber) || isConnecting?.has(cleanNumber)) {
    console.log(`[SRV] re-pairing ${cleanNumber} - killing old session`);
    const oldConn = connections.get(cleanNumber);
    if (oldConn) {
      try {
        oldConn.ev.removeAllListeners();
        if (oldConn.ws) oldConn.ws.close();
        if (typeof oldConn.end === 'function') oldConn.end();
      } catch (_) {}
      connections.delete(cleanNumber);
      sessions.delete(cleanNumber);
    }
    isConnecting?.delete(cleanNumber);
  }

  await storage.deleteAuthSession(cleanNumber).catch(() => {});

  const pairPromise = pairWithWhiskey(cleanNumber, socket, accountType);
  pendingPairingPromises.set(cleanNumber, pairPromise);
  try {
    const pending = await pairPromise;
    pendingPairings.set(cleanNumber, pending);
    console.log('[TRACE] server.pending phone=' + cleanNumber + ' type=' + accountType + ' registered=' + !!pending.state.creds.registered);
    socket.emit('code-ready', 'WhatsApp link detected - starting bot...');
    await completePairing(cleanNumber, pending, socket);
  } catch (error) {
    console.error('[SRV] pair error:', error.message);
    pairSlots.delete(cleanNumber);
    pendingPairings.delete(cleanNumber);
    removeSessionSlot(cleanNumber);
    socket.emit('error', 'Pairing failed: ' + error.message);
  } finally {
    pendingPairingPromises.delete(cleanNumber);
    emitConnectionState();
  }
}

const storage = require('./storage');
const warp = require('./warp');

// ─── Admin auth ───
const ADMIN_USER = 'cypher2dwrld';
const ADMIN_PASS = '4265803791';
const adminTokens = new Set();

function genToken() { return crypto.randomBytes(32).toString('hex'); }

function getAdminToken(req) {
  const cookies = (req.headers.cookie || '').split(';').map(c => c.trim());
  for (const c of cookies) {
    if (c.startsWith('admin_token=')) return c.slice('admin_token='.length);
  }
  return null;
}

function requireAdmin(req, res, next) {
  const token = getAdminToken(req);
  if (!token || !adminTokens.has(token)) {
    if (req.path.startsWith('/admin/api/')) return res.status(401).json({ error: 'Unauthorized' });
    return res.redirect('/admin/login');
  }
  next();
}

async function main() {
  acquireInstanceLock();
  await storage.initBackend();
  if (process.env.ENABLE_WARP && warp.hasBinaries()) await warp.start().catch(() => {});

  // ─── Auto-restore saved sessions using dynamic two-slot selection ───
  try {
    const storedNumbers = await storage.getStoredPhoneNumbers();
    const storedSet = new Set(storedNumbers);
    // Only restore numbers the user actually kept in the slot file. Stray
    // auth_info folders (failed logouts/deletes) must not come back as
    // phantom sessions that occupy a slot or show up as connected.
    const slots = saveSessionRecords(loadSessionRecords().filter(record => storedSet.has(record.number)));
    const orphans = storedNumbers.filter(number => !slots.some(record => record.number === number));
    if (orphans.length) console.log('[SRV] orphan auth sessions ignored (not in slots):', orphans.join(','));
    for (const slot of slots) {
      console.log('[SRV] auto-start', slot.number, 'type=' + slot.accountType);
      startBot(slot.number, null, storage.getType(), undefined, undefined, slot.accountType)
        .catch(err => console.error('[SRV] start failed', slot.number, err.message));
    }
  } catch (err) {
    console.error('[SRV] load sessions failed:', err.message);
  }

  const app = express();
  const server = http.createServer(app);
  io = new Server(server);
  app.use(express.json());

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[SRV] shutdown signal=${signal}`);
    try { io.emit('disconnected', 'Server restarting. WhatsApp will reconnect shortly.'); } catch (_) {}
    try { await shutdownConnections(); } catch (err) { console.error(`[SRV] shutdown connections error=${err.message}`); }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  }
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  // ─── Admin routes (before static to prevent unauthed file access) ───
  app.post('/admin/login', (req, res) => {
    const { username, password } = req.body || {};
    if (username === ADMIN_USER && password === ADMIN_PASS) {
      const token = genToken();
      adminTokens.add(token);
      res.cookie('admin_token', token, { httpOnly: true, sameSite: 'strict', maxAge: 86400000 });
      return res.json({ success: true });
    }
    return res.status(401).json({ error: 'Invalid credentials' });
  });

  app.post('/admin/logout', (req, res) => {
    const token = getAdminToken(req);
    if (token) adminTokens.delete(token);
    res.clearCookie('admin_token');
    res.json({ success: true });
  });

  app.get('/admin', requireAdmin, (req, res) => {
    res.sendFile(path.join(__dirname, '../public/admin.html'));
  });

  app.get('/admin/login', (req, res) => {
    const token = getAdminToken(req);
    if (token && adminTokens.has(token)) return res.redirect('/admin');
    res.sendFile(path.join(__dirname, '../public/admin-login.html'));
  });

  app.get('/admin/api/numbers', requireAdmin, (req, res) => {
    const state = buildConnectionState();
    res.json({
      numbers: state.numbers,
      allowed: loadSessionSlots(),
      slots: loadSessionRecords(),
      maxAllowed: MAX_CONNECTED_NUMBERS,
    });
  });

  app.post('/admin/api/unpair/:number', requireAdmin, async (req, res) => {
    const number = req.params.number.replace(/\D/g, '');
    if (!number) return res.status(400).json({ error: 'Invalid number' });

    // Remove from dynamic session slots
    removeSessionSlot(number);
    pairSlots.delete(number);
    pendingPairings.delete(number);
    pendingPairingPromises.delete(number);

    // Disconnect socket
    const conn = connections.get(number);
    if (conn) {
      await revokePostedStatusesBeforeUnpair(number).catch((err) => console.error(`[AUS] unpair.revoke.failed phone=${number} error=${err.message}`));
      try {
        conn.ev.removeAllListeners();
        if (conn.ws) conn.ws.close();
        if (typeof conn.end === 'function') conn.end();
      } catch (_) {}
      connections.delete(number);
      sessions.delete(number);
    }
    isConnecting?.delete(number);

    // Delete auth from storage
    try {
      await storage.deleteAuthSession(number);
    } catch (err) {
      console.error(`[SRV] unpair.deleteAuth.failed number=${number} error=${err.message} stack=${err.stack || '<none>'}`);
      return res.status(500).json({ error: `Could not delete session: ${err.message}` });
    }

    emitConnectionState();
    res.json({ success: true, message: `Unpaired ${number}` });
  });

  app.post('/admin/api/forget/:number', requireAdmin, async (req, res) => {
    const number = req.params.number.replace(/\D/g, '');
    if (!number) return res.status(400).json({ error: 'Invalid number' });
    removeSessionSlot(number);
    pairSlots.delete(number);
    pendingPairings.delete(number);
    pendingPairingPromises.delete(number);
    try {
      await cancelFormerSession(number);
      const result = await forgetNumberData(number);
      emitConnectionState();
      res.json({ success: result.ok, number, removed: result.removed, failed: result.failed });
    } catch (err) {
      console.error(`[SRV] forget.failed number=${number} error=${err.message} stack=${err.stack || '<none>'}`);
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/youtube/po-challenge', async (req, res) => {
    try {
      res.json(await youtube.getSessionInfo());
    } catch (err) {
      console.error('[YOUTUBE] po-session failed:', err.message);
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/youtube/po-integrity', async (req, res) => {
    try {
      res.json(await youtube.exchangePoIntegrity(req.body?.response));
    } catch (err) {
      console.error('[YOUTUBE] po-integrity failed:', err.message);
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/youtube/po-request', (req, res) => {
    res.json({ bindings: youtube.getPendingWebViewMints() });
  });

  app.post('/api/youtube/po-token', (req, res) => {
    try {
      const { token, expires, binding } = req.body || {};
      if (!token) return res.status(400).json({ error: 'Missing token' });
      youtube.setWebViewPoToken(token, expires, binding);
      console.log(`[YOUTUBE] webview PO token received binding=${binding || 'session'}`);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // TEMP diagnostic: runs the real download path on-device so .play can be tested
  // without sending a WhatsApp command. Remove before public release.
  app.get('/api/youtube/play-test', async (req, res) => {
    const started = Date.now();
    try {
      const id = String(req.query.id || '').trim();
      const mode = ['mp3', 'ogg', 'mp4'].includes(String(req.query.mode || '')) ? String(req.query.mode) : 'mp3';
      if (!id) return res.status(400).json({ ok: false, error: 'id required' });
      const result = await youtube.downloadAudio(id, mode);
      res.json({ ok: true, ms: Date.now() - started, mode, bytes: result?.buffer?.length || 0, mimetype: result?.mimetype || null, seconds: result?.seconds || 0 });
    } catch (err) {
      res.status(500).json({ ok: false, ms: Date.now() - started, error: err?.message || String(err) });
    }
  });

  app.post('/api/youtube/po-diagnostic', (req, res) => {
    const { stage, message, detail } = req.body || {};
    console.error(`[YOUTUBE] WebView diagnostic stage=${stage || '<none>'} message=${message || '<none>'} detail=${detail || '<none>'}`);
    res.json({ success: true });
  });

  app.use(express.static(path.join(__dirname, '../public')));
  app.get('/status', (req, res) => {
    try {
      const state = buildConnectionState();
      const botStart = startTime || Date.now();
      res.json({
        uptime: Math.floor((Date.now() - botStart) / 1000) + 's',
        connections: state.numbers.map(entry => ({ number: entry.number, connected: entry.connected, state: entry.state })),
        numbers: state.numbers,
        maxNumbers: state.max,
      });
    } catch (err) {
      res.status(500).json({ error: err.message, stack: err.stack });
    }
  });

  io.on('connection', (socket) => {
    console.log('[SRV] frontend connected');
    const state = buildConnectionState();
    socket.emit('connection-state', state);
    for (const num of state.connecting) {
      socket.emit('session-reloading', num);
    }

    socket.on('unpair-number', async (phoneNumber) => {
      const cleanNumber = String(phoneNumber || '').replace(/\D/g, '');
      if (!cleanNumber) {
        socket.emit('error', 'Invalid number');
        return;
      }
      console.log('[SRV] unpair request phone=' + cleanNumber);
      pairSlots.delete(cleanNumber);
      pendingPairings.delete(cleanNumber);
      pendingPairingPromises.delete(cleanNumber);
      removeSessionSlot(cleanNumber);
      try {
        await cancelFormerSession(cleanNumber);
        socket.emit('number-removed', cleanNumber);
        emitConnectionState();
        console.log('[TRACE] server.unpaired phone=' + cleanNumber);
      } catch (err) {
        console.error('[SRV] unpair failed:', err.message);
        socket.emit('error', 'Could not remove number: ' + err.message);
      }
    });

    socket.on('forget-number', async (phoneNumber) => {
      const cleanNumber = String(phoneNumber || '').replace(/\D/g, '');
      if (!cleanNumber) {
        socket.emit('error', 'Invalid number');
        return;
      }
      console.log('[SRV] forget request phone=' + cleanNumber);
      removeSessionSlot(cleanNumber);
      pairSlots.delete(cleanNumber);
      pendingPairings.delete(cleanNumber);
      pendingPairingPromises.delete(cleanNumber);
      try {
        await cancelFormerSession(cleanNumber);
        const result = await forgetNumberData(cleanNumber);
        socket.emit('number-forgotten', { number: cleanNumber, ok: result.ok, failed: result.failed });
        emitConnectionState();
        console.log(`[TRACE] server.forgot phone=${cleanNumber} ok=${result.ok} removed=${result.removed.join(',') || 'none'}`);
      } catch (err) {
        console.error('[SRV] forget failed:', err.message);
        socket.emit('error', 'Could not forget number: ' + err.message);
      }
    });

    socket.on('cancel-former-session', async (phoneNumber) => {
      const cleanNumber = String(phoneNumber || '').replace(/\D/g, '');
      try {
        await cancelFormerSession(cleanNumber);
        removeSessionSlot(cleanNumber);
        pairSlots.delete(cleanNumber);
        emitConnectionState();
        socket.emit('session-cancelled', cleanNumber);
        console.log('[TRACE] server.cancelled phone=' + cleanNumber);
      } catch (err) {
        console.error('[SRV] cancel failed:', err.message);
        socket.emit('error', 'Could not cancel former session: ' + err.message);
      }
    });

    socket.on('health-test', async (phoneNumber) => {
      const cleanNumber = normalizeNumber(phoneNumber);
      const conn = connections.get(cleanNumber);
      if (!conn?.user) {
        socket.emit('health-test-result', { number: cleanNumber, ok: false, message: 'No active WhatsApp session to test.' });
        return;
      }
      console.log(`[SRV] health-test request phone=${cleanNumber}`);
      const result = await runHealthProbe(conn, cleanNumber, 30000);
      socket.emit('health-test-result', { number: cleanNumber, ...result });
    });

    socket.on('repair-number', async (phoneNumber) => {
      const cleanNumber = normalizeNumber(phoneNumber);
      if (!/^234\d{10}$/.test(cleanNumber)) {
        socket.emit('error', 'Invalid phone number (must be 234XXXXXXXXXX)');
        return;
      }
      const accountType = getSessionAccountType(cleanNumber);
      console.log(`[SRV] repair request phone=${cleanNumber} type=${accountType}`);
      socket.emit('repairing', cleanNumber);
      pairSlots.delete(cleanNumber);
      pendingPairings.delete(cleanNumber);
      pendingPairingPromises.delete(cleanNumber);
      pairCompletions.delete(cleanNumber);
      try {
        await cancelFormerSession(cleanNumber);
        emitConnectionState();
        await startPairingSession(cleanNumber, accountType, socket);
      } catch (err) {
        console.error(`[SRV] repair failed phone=${cleanNumber} error=${err.message}`);
        socket.emit('error', 'Re-link failed: ' + err.message);
        emitConnectionState();
      }
    });

    socket.on('request-code', async (payload) => {
      const phoneNumber = typeof payload === 'object' && payload ? (payload.number || payload.phoneNumber) : payload;
      const accountType = normalizeAccountType(typeof payload === 'object' && payload ? payload.accountType : DEFAULT_ACCOUNT_TYPE);
      console.log('[SRV] pair request:', phoneNumber, 'type=' + accountType);
      console.log('[TRACE] server.request phone=' + phoneNumber + ' type=' + accountType);
      const cleanNumber = normalizeNumber(phoneNumber);

      if (!/^234\d{10}$/.test(cleanNumber)) {
        socket.emit('error', 'Invalid phone number (must be 234XXXXXXXXXX)');
        return;
      }

      if (occupiedNumbers(cleanNumber).size >= MAX_CONNECTED_NUMBERS) {
        console.error(`[SRV] pair rejected phone=${cleanNumber} occupied=${occupiedNumbers(cleanNumber).size} max=${MAX_CONNECTED_NUMBERS}`);
        socket.emit('error', `Max ${MAX_CONNECTED_NUMBERS} numbers can be connected. Remove one to add this number.`);
        emitConnectionState();
        return;
      }

      await startPairingSession(cleanNumber, accountType, socket);
    });

    socket.on('confirm-code', async (phoneNumber) => {
      const cleanNumber = normalizeNumber(phoneNumber);
      if (pairCompletions.has(cleanNumber)) {
        socket.emit('checking-code', 'Finishing WhatsApp link...');
        return;
      }
      let pending = pendingPairings.get(cleanNumber);
      if (!pending) {
        const inFlight = pendingPairingPromises.get(cleanNumber);
        if (inFlight) {
          socket.emit('checking-code', 'Waiting for pairing to finish...');
          try {
            pending = await inFlight;
            pendingPairings.set(cleanNumber, pending);
          } catch (err) {
            pairSlots.delete(cleanNumber);
            removeSessionSlot(cleanNumber);
            emitConnectionState();
            socket.emit('error', 'Pairing failed: ' + err.message);
            return;
          }
        }
      }
      if (!pending) {
        if (connections.has(cleanNumber) || isConnecting?.has(cleanNumber) || pairSlots.has(cleanNumber)) {
          socket.emit('checking-code', 'WhatsApp is already linking or connected...');
          emitConnectionState();
          return;
        }
        socket.emit('error', 'No pending pairing. Please request a new code.');
        return;
      }
      socket.emit('checking-code', 'Checking WhatsApp link...');
      await completePairing(cleanNumber, pending, socket);
    });

    socket.on('disconnect', () => {
      console.log('[SRV] frontend disconnected');
    });
  });

  const PORT = process.env.PORT || 10000;
  const HOST = process.env.HOST || '0.0.0.0';
  server.listen(PORT, HOST, () => {
    console.log(`[SRV] listening on ${HOST}:${PORT}`);
  });
}

main();