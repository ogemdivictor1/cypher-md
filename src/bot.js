process.on('unhandledRejection', (err) => {
  if (err?.message) console.error('[FATAL]', err.message);
});

// ── Diagnostic: resolve all JID variants for a given raw JID ──
// ── Suppress noisy library logs ──
const suppressPatterns = [
  'Bad MAC', 'Session error', 'Failed to decrypt',
  'Closing session', 'Closing open session',
  'MessageCounterError', 'verifyMAC', 'decryptWhisperMessage',
  'SessionEntry', '_chains', 'registrationId',
  'currentRatchet', 'ephemeralKeyPair', 'lastRemoteEphemeralKey',
  'previousCounter', 'rootKey', 'indexInfo', 'baseKey',
  'baseKeyType', 'remoteIdentityKey', 'pendingPreKey',
  'signedKeyId', 'preKeyId'
];
const isNoise = (s) => suppressPatterns.some(p => s.includes(p));

const signalHealth = {
  closedSessionCount: 0,
  lastClosedSessionAt: 0,
};
const _origStdoutWrite = process.stdout.write.bind(process.stdout);
const _origStderrWrite = process.stderr.write.bind(process.stderr);
process.stdout.write = (chunk) => {
  const s = chunk.toString();
  if (s.trim() && !isNoise(s)) return _origStdoutWrite(s);
};
process.stderr.write = (chunk) => {
  const s = chunk.toString();
  if (s.includes('Decrypted message with closed session.')) {
    signalHealth.closedSessionCount++;
    signalHealth.lastClosedSessionAt = Date.now();
  }
  if (s.trim() && !isNoise(s)) return _origStderrWrite(s);
};

const storage = require('./storage');
const { openContactStore } = require('./contact-store');
const { openViewOnceStore } = require('./viewonce-store');

const youtube = require('./youtube');
const { execFile } = require('child_process');

const {
  makeWASocket,
  DisconnectReason,
  fetchLatestWaWebVersion,
  downloadMediaMessage,
  generateWAMessage,
  normalizeMessageContent,
  areJidsSameUser,
  jidNormalizedUser,
  getKeyAuthor,
  getAggregateVotesInPollMessage,
  updateMessageWithPollUpdate,
  decryptPollVote,
  proto,
  Browsers
} = require('@lordmega/baileys');

const ALLOWED_HISTORY_SYNC_TYPES = new Set([
  proto.HistorySync.HistorySyncType.INITIAL_BOOTSTRAP,
  proto.HistorySync.HistorySyncType.PUSH_NAME,
  proto.HistorySync.HistorySyncType.RECENT,
  proto.HistorySync.HistorySyncType.FULL
]);

const { Boom } = require('@hapi/boom');
const pino = require('pino');
const path = require('path');
const fs = require('fs');
const fsPromises = require('fs').promises;
const os = require('os');
const dns = require('dns');
const https = require('https');
const image = require('./image');
const audioFx = require('./audio-fx');
const sticker = require('./sticker');
const WA_HOST = 'web.whatsapp.com';
let waIpCache = null;
let cachedWaVersion = null;

function refreshWaIp() {
  return new Promise(resolve => {
    dns.lookup(WA_HOST, { all: true }, (err, addresses) => {
      if (!err && addresses && addresses.length) {
        const found = addresses.find(item => item.family === 4) || addresses[0];
        if (found && found.address !== waIpCache) {
          waIpCache = found.address;
          console.log(`[NET] ${WA_HOST} -> ${waIpCache}`);
        }
      } else if (err && !waIpCache) {
        console.warn(`[NET] ${WA_HOST} lookup failed: ${err.message}`);
      }
      resolve(waIpCache);
    });
  });
}

const waAgent = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 15000,
  maxSockets: 4,
  lookup: (hostname, options, callback) => {
    if (hostname === WA_HOST && waIpCache) {
      if (options && options.all) return callback(null, [{ address: waIpCache, family: 4 }]);
      return callback(null, waIpCache, 4);
    }
    dns.lookup(hostname, options, callback);
  }
});

setInterval(refreshWaIp, 5 * 60 * 1000).unref?.();
refreshWaIp();

const MENU_BANNER = path.join(__dirname, '..', 'assets', 'banner.jpg');
const CYPHER_MD_LOGO = path.join(__dirname, '..', 'public', 'logo.png');
const { YOUTUBE_DL_PATH } = require('youtube-dl-exec/src/constants');

const ytDlpPath = process.env.YT_DLP_PATH || YOUTUBE_DL_PATH;

function audioMime(buf) {
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) return 'audio/mpeg';
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'audio/webm';
  if (buf[0] === 0x66 && buf[1] === 0x74 && buf[2] === 0x79 && buf[3] === 0x70) return 'audio/mp4';
  if (buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) return 'audio/mp4';
  return 'audio/mpeg';
}

function audioSeconds(buf) {
  try {
    const offset = buf.indexOf(Buffer.from('mvhd'));
    if (offset < 4 || offset + 32 > buf.length) return undefined;
    const start = offset - 4;
    const version = buf[start + 8];
    let timescale;
    let duration;
    if (version === 0) {
      timescale = buf.readUInt32BE(start + 20);
      duration = buf.readUInt32BE(start + 24);
    } else if (version === 1) {
      timescale = buf.readUInt32BE(start + 28);
      duration = Number(buf.readBigUInt64BE(start + 32));
    }
    if (!timescale || !duration || !Number.isFinite(duration)) return undefined;
    const seconds = Math.max(1, Math.round(duration / timescale));
    return Number.isFinite(seconds) ? seconds : undefined;
  } catch (_) {
    return undefined;
  }
}

// ------------------------------------------------------------------
// State (all in‑memory, no database)
// ------------------------------------------------------------------
const connections = new Map();           // phoneNumber -> socket instance (EXPORTED)
const sessions = new Map();              // phoneNumber -> per-number state (EXPORTED)
const startTime = Date.now();
const connectedNumbers = new Set();
const reconnectAttempts = new Map();
const reconnectTimers = new Map();
const isConnecting = new Map();
const consecutive428 = new Map();
const lastStream515At = new Map();
function getViewOnceInner(message) {
  return message?.viewOnceMessageV2?.message
    || message?.viewOnceMessage?.message
    || message?.viewOnceMessageV2Extension?.message
    || null;
}
function hasInlineViewOnce(message) {
  return !!(message?.imageMessage?.viewOnce || message?.videoMessage?.viewOnce || message?.audioMessage?.viewOnce);
}
function getViewOnceMedia(message) {
  const source = getViewOnceInner(message) || message;
  return source?.imageMessage || source?.videoMessage || source?.audioMessage || null;
}

const MONITOR_MEDIA_MAX_BYTES = Math.max(1024 * 1024, Number(process.env.MONITOR_MEDIA_MAX_BYTES) || 25 * 1024 * 1024);

function monitorMediaKind(message) {
  const inner = getViewOnceInner(message) || message || {};
  if (inner.imageMessage) return 'image';
  if (inner.videoMessage) return 'video';
  if (inner.audioMessage) return 'audio';
  if (inner.documentMessage) return 'document';
  if (inner.stickerMessage) return 'sticker';
  return '';
}

function monitorMediaNode(message) {
  const inner = getViewOnceInner(message) || message || {};
  return inner.imageMessage || inner.videoMessage || inner.audioMessage || inner.documentMessage || inner.stickerMessage || null;
}

async function bufferMonitoredMedia(conn, msg, entry) {
  const kind = monitorMediaKind(msg?.message);
  const node = monitorMediaNode(msg?.message);
  if (!kind || !node) return;
  const inner = getViewOnceInner(msg.message) || msg.message || {};
  entry.mediaType = kind;
  entry.mimetype = node.mimetype || '';
  entry.fileName = node.fileName || '';
  if (!node.url && !node.directPath) {
    console.log(`[MON] media.no-url kind=${kind} viewOnce=${!!getViewOnceInner(msg.message)}`);
    return;
  }
  try {
    const buffer = await downloadMediaMessage({ key: msg.key, message: inner }, 'buffer', {}, {
      logger: pino({ level: 'silent' }),
      reuploadRequest: conn.updateMediaMessage
    });
    if (!buffer) return;
    if (buffer.length > MONITOR_MEDIA_MAX_BYTES) {
      entry.content = `[${kind} too large: ${buffer.length} bytes]`;
      console.log(`[MON] media.too-large kind=${kind} bytes=${buffer.length} limit=${MONITOR_MEDIA_MAX_BYTES}`);
      return;
    }
    if (kind === 'image') {
      try {
        entry.mediaBuffer = await image.toJpeg(buffer, { quality: 90 });
      } catch (err) {
        console.log(`[MON] media.recompress.failed kind=image error=${err.message}`);
        entry.mediaBuffer = buffer;
      }
    } else {
      entry.mediaBuffer = buffer;
    }
    console.log(`[MON] media.buffered kind=${kind} bytes=${entry.mediaBuffer.length} viewOnce=${!!getViewOnceInner(msg.message)}`);
  } catch (err) {
    console.log(`[MON] media.buffer.failed kind=${kind} error=${err.message}`);
  }
}

async function sendMonitoredMedia(conn, jid, stored, caption) {
  if (!stored?.mediaBuffer || !stored.mediaType) {
    await conn.sendMessage(jid, { text: caption });
    return;
  }
  const buffer = stored.mediaBuffer;
  const mimetype = stored.mimetype || '';
  if (stored.mediaType === 'image') {
    await sendImageViaFile(conn, jid, buffer, caption);
    return;
  }
  if (stored.mediaType === 'video') {
    await conn.sendMessage(jid, { video: buffer, caption, mimetype: mimetype || 'video/mp4' });
    return;
  }
  if (stored.mediaType === 'audio') {
    await conn.sendMessage(jid, { text: caption });
    await conn.sendMessage(jid, { audio: buffer, mimetype: mimetype || 'audio/ogg', ptt: false });
    return;
  }
  if (stored.mediaType === 'document') {
    await conn.sendMessage(jid, { document: buffer, mimetype: mimetype || 'application/octet-stream', fileName: stored.fileName || 'file', caption });
    return;
  }
  if (stored.mediaType === 'sticker') {
    await conn.sendMessage(jid, { text: caption });
    await conn.sendMessage(jid, { sticker: buffer });
    return;
  }
  await conn.sendMessage(jid, { text: caption });
}

function markMonitorVvForwarded(state, id) {
  const map = state.monitorVvForwarded || (state.monitorVvForwarded = new Map());
  const now = Date.now();
  for (const [key, ts] of map) {
    if (now - ts > 24 * 60 * 60 * 1000) map.delete(key);
  }
  map.set(id, now);
  if (map.size > 5000) map.delete(map.keys().next().value);
}
// Anti-link & anti-spam
const linkWhitelist = new Set(['youtube.com', 'youtu.be', 'google.com', 'github.com', 'wa.me']);
const SPAM_WINDOW_MS = 4000;
const SPAM_MAX_MSGS = 5;
const LINK_WARN_LIMIT = 5;

const groupMetaCache = new Map();
const GROUP_CACHE_TTL = 30000;
const PLAY_CHOICE_TTL_MS = 5 * 60 * 1000;
const pendingReveals = new Set();
const REACTION_STORE_TTL_MS = 24 * 60 * 60 * 1000;
const REACTION_STORE_LIMIT = 20000;
const removeUnreactPending = new Map();
const REMOVEUNREACT_CONFIRM_TTL_MS = 5 * 60 * 1000;

const normalizeJid = (jid) => { if (!jid) return ''; return jid.split(':')[0].split('@')[0].split('.')[0].replace(/[^0-9]/g, ''); };

function getContactStore(state) {
  if (!state) return null;
  if (state.contactStoreReady) return state.contactStore;
  state.contactStoreReady = true;
  const store = openContactStore(state.phoneNumber);
  state.contactStore = store || null;
  if (store) console.log(`[CONTACTS] store=sqlite file=${store.file}`);
  else console.log('[CONTACTS] store=json reason=sqlite-unavailable');
  return state.contactStore;
}

function closeContactStore(state, reason) {
  if (!state || !state.contactStore || typeof state.contactStore.close !== 'function') return;
  const phoneNumber = state.phoneNumber;
  try {
    state.contactStore.close();
    console.log(`[CONTACTS] store.close.ok phone=${phoneNumber} reason=${reason}`);
  } catch (err) {
    console.warn(`[CONTACTS] store.close.failed phone=${phoneNumber} reason=${reason} error=${err?.message || String(err)}`);
  }
  state.contactStore = null;
}

function getViewOnceStore(state) {
  if (!state) return null;
  if (state.viewOnceStoreReady) return state.viewOnceStore;
  state.viewOnceStoreReady = true;
  try {
    state.viewOnceStore = openViewOnceStore(state.phoneNumber);
    console.log(`[VVO] store dir=${state.viewOnceStore.dir} ttlHours=${state.viewOnceStore.ttlHours}`);
  } catch (err) {
    state.viewOnceStore = null;
    console.warn('[VVO] store.init.failed:', err.message);
  }
  return state.viewOnceStore;
}

function getSavedViewOnce(state, id) {
  try {
    return getViewOnceStore(state)?.get(id) || null;
  } catch (err) {
    console.warn(`[VVO] get.failed id=${id} error=${err.message}`);
    return null;
  }
}

async function sendSavedViewOnce(conn, targetJid, saved) {
  const buffer = saved.buffer;
  if (saved.type === 'image') {
    const caption = saved.caption ? `${saved.caption}\n\n📸 View-once revealed!` : '📸 View-once revealed!';
    await conn.sendMessage(targetJid, { image: buffer, caption });
  } else if (saved.type === 'video') {
    const caption = saved.caption ? `${saved.caption}\n\n🎬 View-once revealed!` : '🎬 View-once revealed!';
    await conn.sendMessage(targetJid, { video: buffer, caption });
  } else if (saved.type === 'audio') {
    await conn.sendMessage(targetJid, { audio: buffer, mimetype: saved.mimetype || 'audio/ogg' });
  } else {
    throw new Error(`Unsupported saved media type: ${saved.type || 'unknown'}`);
  }
}

async function persistViewOnce(conn, state, msg) {
  if (!state || !msg?.key?.id || msg.key.fromMe) return;
  const kind = monitorMediaKind(msg.message);
  const node = monitorMediaNode(msg.message);
  if (!kind || !node) return;
  const store = getViewOnceStore(state);
  if (!store) return;
  if (store.has(msg.key.id)) return;
  if (!state.viewOnceSaving) state.viewOnceSaving = new Set();
  if (state.viewOnceSaving.has(msg.key.id)) return;
  state.viewOnceSaving.add(msg.key.id);
  try {
    const buffer = await downloadMediaMessage(msg, 'buffer', {}, {
      logger: pino({ level: 'silent' }),
      reuploadRequest: conn.updateMediaMessage
    });
    if (!buffer?.length) {
      console.log(`[VVO] save.skip id=${msg.key.id} reason=empty`);
      return;
    }
    store.save(msg.key.id, {
      type: kind,
      mimetype: node.mimetype || '',
      fileName: node.fileName || '',
      caption: node.caption || '',
      chat: msg.key.remoteJid || '',
      sender: msg.key.participant || msg.key.remoteJid || '',
    }, buffer);
    console.log(`[VVO] saved id=${msg.key.id} type=${kind} bytes=${buffer.length} ttlHours=${store.ttlHours}`);
  } catch (err) {
    console.log(`[VVO] save.failed id=${msg.key.id} error=${err.message}`);
  } finally {
    state.viewOnceSaving.delete(msg.key.id);
  }
}

function lidMapOf(source) {
  const state = source?.state || source;
  return state?.lidToPhone || null;
}

function setLidMapping(source, lid, pn) {
  const state = source?.state || source;
  const map = state?.lidToPhone;
  const lidDigits = normalizeJid(lid);
  const pnDigits = normalizeJid(pn);
  if (!map || !lidDigits || !pnDigits || lidDigits === pnDigits) return;
  map.set(lidDigits, pnDigits);
  map.set(pnDigits, lidDigits);
  try {
    getContactStore(state)?.upsertLidMappings([{ lid: lidDigits, pn: pnDigits }]);
  } catch (err) {
    console.log(`[CONTACTS] lid.persist.failed error=${err?.message || String(err)}`);
  }
}

const statusBareJid = (jid) => { try { return jidNormalizedUser(jid) || ''; } catch { return ''; } };
const hadDeviceSuffix = (jid) => /:\d+@/.test(String(jid || ''));

const STATUS_LIKE_REACTION = String.fromCodePoint(0x1F49A);
const AUTO_STATUS_DEFAULT_INTERVAL_MS = 24 * 60 * 60 * 1000;
const AUTO_STATUS_MIN_INTERVAL_MS = 60 * 60 * 1000;
const AUTO_STATUS_MAX_ITEMS = 100;
const AUTO_STATUS_MAX_POSTED = 50;
const AUTO_STATUS_MEDIA_ROOT = process.env.CYPHER_DATA_DIR
  ? path.join(process.env.CYPHER_DATA_DIR, 'status_media')
  : path.join(__dirname, '..', 'status_media');
const AUS_MAX_AUDIENCE = (() => {
  const raw = process.env.AUS_MAX_AUDIENCE;
  if (raw === undefined || raw === '') return Number.POSITIVE_INFINITY;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : Number.POSITIVE_INFINITY;
})();
const AUS_MAX_LABEL = Number.isFinite(AUS_MAX_AUDIENCE) ? String(AUS_MAX_AUDIENCE) : 'none';
const AUS_SEND_TIMEOUT_MS = Math.max(10000, Number(process.env.AUS_SEND_TIMEOUT_MS) || 300000);
const AUS_REVOKE_CHUNK_SIZE = Math.max(25, Math.floor(Number(process.env.AUS_REVOKE_CHUNK_SIZE) || 200));
const CONTACT_REFRESH_REQUEST_TYPE = 14;
const CONTACT_REFRESH_MIN_INTERVAL_MS = 24 * 60 * 60 * 1000;
const CONTACT_REFRESH_AUTO_DELAY_MS = 20000;
const CONTACT_REFRESH_SEND_TIMEOUT_MS = 8000;
const CONTACT_REFRESH_RETRY_DELAY_MS = 25000;

const jidKind = (jid) => {
  if (!jid) return 'none';
  if (jid.endsWith('@lid')) return 'lid';
  if (jid.endsWith('@s.whatsapp.net')) return 'pn';
  return 'other';
};

const summarizeJidKinds = (list = []) => {
  const counts = { lid: 0, pn: 0, other: 0 };
  for (const jid of list) counts[jidKind(jid)]++;
  return `lid=${counts.lid},pn=${counts.pn},other=${counts.other}`;
};

const errText = (err) => {
  const name = err?.name || 'Error';
  const message = err?.message || String(err);
  const stack = String(err?.stack || '').split('\n').slice(0, 4).join(' | ');
  return `${name}: ${message} stack=${stack || 'none'}`;
};

const logStatus = (event, fields = {}) => {
  const suffix = Object.entries(fields)
    .map(([key, value]) => `${key}=${value === undefined || value === null || value === '' ? 'none' : value}`)
    .join(' ');
  console.log(`[STATUS] event=${event} ${suffix}`.trimEnd());
};

async function processAutoStatus(conn, state, msg, upsertType) {
  const key = msg?.key;
  if (!key || key.remoteJid !== 'status@broadcast' || key.fromMe) return;

  const statusId = key.id || '';
  const seen = state.autoStatusSeen || (state.autoStatusSeen = new Set());
  const dedupeKey = `${key.remoteJid}|${statusId}|${key.participant || key.remoteJidAlt || ''}`;
  if (seen.has(dedupeKey)) {
    logStatus('duplicate-skipped', { id: statusId, dedupeKeyLength: dedupeKey.length });
    return;
  }
  seen.add(dedupeKey);
  if (seen.size > 5000) {
    seen.delete(seen.values().next().value);
  }

  const rawParticipant = key.participant || msg.participant || '';
  const participantAlt = key.participantAlt || msg.participantAlt || '';
  const remoteJidAlt = key.remoteJidAlt || '';
  const statusLid = [rawParticipant, participantAlt].map(statusBareJid).find(jid => jid.endsWith('@lid')) || '';
  const statusPn = [remoteJidAlt, participantAlt, rawParticipant].map(statusBareJid).find(jid => jid.endsWith('@s.whatsapp.net')) || '';
  const incomingParticipant = rawParticipant || statusLid || statusPn;
  const ownPnRaw = conn.user?.id || conn.creds?.me?.id || '';
  const ownLidRaw = conn.user?.lid || conn.creds?.me?.lid || '';
  const ownPn = statusBareJid(ownPnRaw);
  const ownLid = statusBareJid(ownLidRaw);
  const readAddressMode = String(process.env.STATUS_READ_ADDRESS || 'pn').toLowerCase();
  const reactAddressMode = String(process.env.STATUS_REACT_KEY_ADDRESS || 'lid').toLowerCase();
  const jidListMode = String(process.env.STATUS_JIDLIST_MODE || 'auto').toLowerCase();

  const viewParticipant = readAddressMode === 'lid' ? (statusLid || statusPn) : (statusPn || statusLid);
  const reactParticipant = reactAddressMode === 'pn' ? (statusPn || statusLid) : (statusLid || statusPn);
  let statusJidList = [];
  if (jidListMode === 'pn') {
    statusJidList = [statusPn, ownPn];
  } else if (jidListMode === 'lid') {
    statusJidList = [statusLid, ownLid];
  } else if (jidListMode === 'both') {
    statusJidList = [statusLid, statusPn, ownLid, ownPn];
  } else if (jidListMode === 'target') {
    statusJidList = [statusLid || statusPn];
  } else if (statusLid && ownLid) {
    statusJidList = [statusLid, ownLid];
  } else {
    statusJidList = [statusPn || statusLid, ownPn];
  }
  statusJidList = [...new Set(statusJidList.map(statusBareJid).filter(Boolean))];

  const readKey = {
    remoteJid: key.remoteJid,
    id: statusId,
    participant: viewParticipant || incomingParticipant,
    fromMe: false
  };
  const reactKey = {
    remoteJid: 'status@broadcast',
    id: statusId,
    participant: reactParticipant || incomingParticipant,
    fromMe: false
  };
  const reactionCodePoints = [...STATUS_LIKE_REACTION]
    .map(char => `U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`)
    .join('');

  logStatus('incoming', {
    id: statusId,
    upsertType,
    remoteJid: key.remoteJid,
    incomingParticipant: incomingParticipant || 'none',
    incomingKind: jidKind(incomingParticipant),
    participantAlt: participantAlt || 'none',
    participantAltKind: jidKind(participantAlt),
    remoteJidAlt: remoteJidAlt || 'none',
    remoteJidAltKind: jidKind(remoteJidAlt),
    statusLid: statusLid || 'none',
    statusPn: statusPn || 'none',
    ownLidKind: jidKind(ownLid),
    ownPnKind: jidKind(ownPn),
    ownLidHadDevice: hadDeviceSuffix(ownLidRaw),
    ownPnHadDevice: hadDeviceSuffix(ownPnRaw)
  });

  const viewEnabled = state.autoStatusView && typeof conn.readMessages === 'function';
  const likeEnabled = state.autoStatusLike && typeof conn.sendMessage === 'function';
  const handlingStartedAt = Date.now();

  const likeTask = (async () => {
    if (!likeEnabled) {
      logStatus('like.skipped', {
        id: statusId,
        enabled: !!state.autoStatusLike,
        hasSendMessage: typeof conn.sendMessage === 'function'
      });
      return;
    }
    const startedAt = Date.now();
    logStatus('like.prepare', {
      id: statusId,
      reaction: 'green-heart',
      reactionCodePoints,
      reactionLength: [...STATUS_LIKE_REACTION].length,
      addressMode: reactAddressMode,
      participant: reactKey.participant || 'none',
      participantKind: jidKind(reactKey.participant),
      jidListMode,
      jidListCount: statusJidList.length,
      jidListKinds: statusJidList.map(jidKind).join('|') || 'none',
      jidList: statusJidList.join(',') || 'none',
      sinceIncomingMs: startedAt - handlingStartedAt
    });
    try {
      const result = await conn.sendMessage(
        'status@broadcast',
        { react: { text: STATUS_LIKE_REACTION, key: reactKey } },
        statusJidList.length ? { statusJidList } : {}
      );
      logStatus('like.call-resolved', {
        id: statusId,
        sentId: result?.key?.id || 'none',
        durationMs: Date.now() - startedAt,
        sinceIncomingMs: Date.now() - handlingStartedAt,
        note: 'server-ack-required'
      });
    } catch (err) {
      logStatus('like.failed', {
        id: statusId,
        durationMs: Date.now() - startedAt,
        sinceIncomingMs: Date.now() - handlingStartedAt,
        error: errText(err)
      });
    }
  })();

  const viewTask = (async () => {
    if (!viewEnabled) {
      logStatus('view.skipped', {
        id: statusId,
        enabled: !!state.autoStatusView,
        hasReadMessages: typeof conn.readMessages === 'function'
      });
      return;
    }
    const startedAt = Date.now();
    logStatus('view.prepare', {
      id: statusId,
      addressMode: readAddressMode,
      participant: readKey.participant || 'none',
      participantKind: jidKind(readKey.participant),
      hasReadMessages: true,
      sinceIncomingMs: startedAt - handlingStartedAt
    });
    try {
      await conn.readMessages([readKey]);
      logStatus('view.call-resolved', {
        id: statusId,
        participantKind: jidKind(readKey.participant),
        durationMs: Date.now() - startedAt,
        sinceIncomingMs: Date.now() - handlingStartedAt,
        note: 'server-ack-required'
      });
    } catch (err) {
      logStatus('view.failed', {
        id: statusId,
        durationMs: Date.now() - startedAt,
        sinceIncomingMs: Date.now() - handlingStartedAt,
        error: errText(err)
      });
    }
  })();

  await Promise.allSettled([likeTask, viewTask]);
}

function waitForStatusAck(conn, id, timeoutMs = 12000) {
  if (!conn || !id) return Promise.resolve({ id: id || '', timeout: true });
  conn._statusAckWaiters ||= new Map();
  conn._statusAckHistory ||= new Map();
  if (conn._statusAckHistory.has(id)) {
    const ack = conn._statusAckHistory.get(id);
    conn._statusAckHistory.delete(id);
    return Promise.resolve(ack);
  }
  return new Promise((resolve) => {
    const finish = (ack) => {
      clearTimeout(timer);
      conn._statusAckWaiters.delete(id);
      resolve(ack);
    };
    const timer = setTimeout(() => finish({ id, timeout: true }), timeoutMs);
    conn._statusAckWaiters.set(id, finish);
  });
}

function statusAckFromAttrs(attrs) {
  return {
    id: attrs?.id || '',
    tag: 'ack',
    from: attrs?.from || '',
    to: attrs?.to || '',
    type: attrs?.type || '',
    error: attrs?.error || '',
    participant: attrs?.participant || '',
    class: attrs?.class || ''
  };
}

function ensureContactRefresh(state) {
  if (!state || typeof state !== 'object') return { lastRequestAt: 0, lastBefore: 0, lastReason: '', lastAdded: 0 };
  if (!state.contactRefresh || typeof state.contactRefresh !== 'object') state.contactRefresh = {};
  const cfg = state.contactRefresh;
  if (!Number.isFinite(cfg.lastRequestAt)) cfg.lastRequestAt = 0;
  if (!Number.isFinite(cfg.lastBefore)) cfg.lastBefore = 0;
  if (typeof cfg.lastReason !== 'string') cfg.lastReason = '';
  if (!Number.isFinite(cfg.lastAdded)) cfg.lastAdded = 0;
  return cfg;
}

function ensureAutoUpdateStatus(state) {
  if (!state.autoUpdateStatus || typeof state.autoUpdateStatus !== 'object') state.autoUpdateStatus = {};
  const cfg = state.autoUpdateStatus;
  if (typeof cfg.enabled !== 'boolean') cfg.enabled = false;
  if (!Number.isFinite(cfg.intervalMs) || cfg.intervalMs < AUTO_STATUS_MIN_INTERVAL_MS) {
    cfg.intervalMs = AUTO_STATUS_DEFAULT_INTERVAL_MS;
  }
  if (!Number.isFinite(cfg.nextAt)) cfg.nextAt = 0;
  if (!Number.isFinite(cfg.index)) cfg.index = 0;
  if (!Number.isFinite(cfg.lastAt)) cfg.lastAt = 0;
  if (typeof cfg.lastError !== 'string') cfg.lastError = '';
  if (!Array.isArray(cfg.items)) cfg.items = [];
  if (!Array.isArray(cfg.audience)) cfg.audience = [];
  if (!Array.isArray(cfg.posted)) cfg.posted = [];
  return cfg;
}

function normalizePostedStatusName(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').slice(0, 40);
}

function defaultPostedStatusName(item, index) {
  const raw = item?.kind === 'image'
    ? (item.caption || (item.file ? path.parse(item.file).name : ''))
    : (item?.text || '');
  const cleaned = normalizePostedStatusName(String(raw || '').replace(/[\r\n]+/g, ' '));
  return cleaned || `status-${index + 1}`;
}

function findPostedStatus(cfg, name) {
  const target = normalizePostedStatusName(name).toLowerCase();
  if (!target) return null;
  const posted = Array.isArray(cfg?.posted) ? cfg.posted : [];
  for (let i = posted.length - 1; i >= 0; i--) {
    if (String(posted[i]?.name || '').toLowerCase() === target) return posted[i];
  }
  return null;
}

function uniquePostedStatusName(cfg, base) {
  const root = normalizePostedStatusName(base) || 'status';
  let name = root;
  let n = 2;
  while (findPostedStatus(cfg, name)) {
    const suffix = `-${n++}`;
    name = `${root.slice(0, Math.max(1, 40 - suffix.length))}${suffix}`;
  }
  return name;
}

function registerPostedStatus(cfg, name, item, sent, index, postingDevice = '') {
  const id = sent?.key?.id;
  if (!id) return null;
  const participant = sent?.key?.participant || postingDevice || '';
  const entry = {
    name: uniquePostedStatusName(cfg, name),
    id: String(id),
    key: {
      remoteJid: sent?.key?.remoteJid || 'status@broadcast',
      id: String(id),
      fromMe: sent?.key?.fromMe !== false,
      ...(participant ? { participant } : {})
    },
    postedAt: Date.now(),
    kind: item?.kind === 'text' ? 'text' : 'image',
    itemId: typeof item?.id === 'string' ? item.id : '',
    index: Number.isInteger(index) ? index : 0
  };
  cfg.posted.unshift(entry);
  if (cfg.posted.length > AUTO_STATUS_MAX_POSTED) cfg.posted.length = AUTO_STATUS_MAX_POSTED;
  return entry;
}

function autoStatusPhoneJid(value) {
  const raw = String(value || '').trim();
  if (!raw || raw.endsWith('@lid') || raw.endsWith('@g.us') || raw.endsWith('@broadcast')) return '';
  if (!raw.includes('@')) {
    const digits = raw.replace(/\D/g, '');
    return digits.length >= 6 ? `${digits}@s.whatsapp.net` : '';
  }
  if (!raw.endsWith('@s.whatsapp.net')) return '';
  const normalized = statusBareJid(raw);
  const user = normalized.split('@')[0];
  return user ? `${user}@s.whatsapp.net` : '';
}

function autoStatusAudienceEntry(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (raw.endsWith('@lid')) return jidNormalizedUser(raw);
  return autoStatusPhoneJid(raw);
}

function buildAutoUpdateStatusAudience(conn, state) {
  const audience = new Set();
  const add = (value) => {
    const jid = autoStatusAudienceEntry(value);
    if (jid) audience.add(jid);
  };
  add(conn.user?.id);
  add(state?.ownerNumber);
  const people = canonicalContactPeople(state);
  for (const person of people.values()) add(person.lid || person.pn);
  for (const n of state?.autoUpdateStatus?.audience || []) add(n);
  const contactCount = people.size;
  const rawContactCount = state?.knownContacts?.size || 0;
  if (!contactCount) {
    for (const n of state?.monitoredNumbers || []) add(n);
    for (const n of state?.aiTargets || []) add(n);
    for (const [a, b] of state?.lidToPhone || []) { add(a); add(b); }
  }
  console.log(`[AUS] audience.build people=${contactCount} rawIds=${rawContactCount} manual=${state?.autoUpdateStatus?.audience?.length || 0} total=${audience.size} fallback=${contactCount ? 'none' : 'tracked-lists'}`);
  return [...audience];
}

async function resolveAutoUpdateStatusAudience(conn, audience) {
  const meLid = conn.user?.lid;
  const lidMapping = conn.signalRepository?.lidMapping;
  if (!meLid || !lidMapping?.getLIDsForPNs) {
    return { audience, pnCount: 0, mappedCount: 0, skipped: [] };
  }
  const recipients = audience.map(jidNormalizedUser);
  recipients.push(jidNormalizedUser(meLid));
  const pnRecipients = [...new Set(recipients.filter(jid => jid.endsWith('@s.whatsapp.net')))];
  let mappings = [];
  try {
    mappings = (await lidMapping.getLIDsForPNs(pnRecipients)) || [];
  } catch (err) {
    console.error(`[AUS] audience.resolve.failed pnCount=${pnRecipients.length} error=${err.message}`);
  }
  const lidByPn = new Map(
    mappings
      .map(({ pn, lid }) => [jidNormalizedUser(pn), jidNormalizedUser(lid)])
      .filter(([pn, lid]) => pn && lid)
  );
  const resolved = [];
  const skipped = [];
  for (const jid of recipients) {
    if (jid.endsWith('@lid')) {
      resolved.push(jid);
    } else if (jid.endsWith('@s.whatsapp.net')) {
      const lid = lidByPn.get(jid);
      if (lid) resolved.push(lid);
      else skipped.push(jid);
    }
  }
  const unique = [...new Set(resolved)];
  console.log(`[AUS] audience.resolve pnCount=${pnRecipients.length} mapped=${lidByPn.size} resolved=${unique.length} skipped=${skipped.length} kinds=${summarizeJidKinds(unique)}${skipped.length ? ` skippedSample=${skipped.slice(0, 5).join(',')}` : ''}`);
  return { audience: unique, pnCount: pnRecipients.length, mappedCount: lidByPn.size, skipped };
}

async function resolveStatusRevokeAudience(conn, state) {
  const requested = buildAutoUpdateStatusAudience(conn, state);
  const resolved = await resolveAutoUpdateStatusAudience(conn, requested);
  const audience = resolved.audience.length > AUS_MAX_AUDIENCE
    ? resolved.audience.slice(0, AUS_MAX_AUDIENCE)
    : resolved.audience;
  console.log(`[AUS] revoke.audience resolved=${resolved.audience.length} using=${audience.length} limit=${AUS_MAX_LABEL} chunk=${AUS_REVOKE_CHUNK_SIZE}`);
  return audience;
}

function chunkArray(items, size) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

function statusRevokeKeyCandidates(conn, id, exactKey = null) {
  const candidates = [];
  const seen = new Set();
  const add = (key) => {
    if (!key || !key.id) return;
    const sig = JSON.stringify(key);
    if (seen.has(sig)) return;
    seen.add(sig);
    candidates.push(key);
  };
  add(exactKey);
  const pn = String(conn.user?.id || '');
  const bare = pn.split(':')[0];
  if (bare) add({ remoteJid: 'status@broadcast', id, fromMe: true, participant: `${bare}@s.whatsapp.net` });
  if (pn) add({ remoteJid: 'status@broadcast', id, fromMe: true, participant: pn });
  const lid = conn.user?.lid;
  if (lid) add({ remoteJid: 'status@broadcast', id, fromMe: true, participant: lid });
  add({ remoteJid: 'status@broadcast', id, fromMe: true });
  return candidates;
}

async function runStatusRevokeJob(conn, state, targets, label, replyTo) {
  if (!conn || !Array.isArray(targets) || !targets.length) return;
  if (conn._ausRevokeBusy) {
    console.log(`[AUS] revoke.busy label=${label}`);
    if (replyTo) await conn.sendMessage(replyTo, { text: 'A revoke job is already running. Wait for it to finish.' }).catch(() => {});
    return;
  }
  conn._ausRevokeBusy = true;
  const startedAt = Date.now();
  const storedTargets = targets.filter(target => target.stored && target.key?.id);
  const rawTargets = targets.filter(target => !(target.stored && target.key?.id));
  console.log(`[AUS] revoke.job.start label=${label} targets=${targets.length} stored=${storedTargets.length} raw=${rawTargets.length}`);
  let attempts = 0;
  const failed = [];
  try {
    let revokeAudience = [];
    if (storedTargets.length) {
      revokeAudience = await resolveStatusRevokeAudience(conn, state);
      console.log(`[AUS] revoke.job.audience recipients=${revokeAudience.length} chunks=${Math.ceil(revokeAudience.length / AUS_REVOKE_CHUNK_SIZE)}`);
    }
    for (const target of storedTargets) {
      const chunks = revokeAudience.length ? chunkArray(revokeAudience, AUS_REVOKE_CHUNK_SIZE) : [[]];
      let targetFailed = false;
      for (let ci = 0; ci < chunks.length; ci++) {
        const chunk = chunks[ci];
        try {
          const options = chunk.length ? { statusJidList: chunk } : {};
          const sentMsg = await conn.sendMessage('status@broadcast', { delete: target.key }, options);
          attempts++;
          console.log(`[AUS] revoke.chunk.ok id=${target.id} chunk=${ci + 1}/${chunks.length} recipients=${chunk.length} outer=${sentMsg?.key?.id || 'none'}`);
        } catch (err) {
          targetFailed = true;
          failed.push(`${target.id}:chunk${ci + 1}:${errText(err)}`);
          console.log(`[AUS] revoke.chunk.failed id=${target.id} chunk=${ci + 1}/${chunks.length} recipients=${chunk.length} error=${errText(err)}`);
        }
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      if (!targetFailed && target.stored) {
        const cfg = ensureAutoUpdateStatus(state);
        const before = cfg.posted.length;
        cfg.posted = cfg.posted.filter(p => p !== target.stored && p.id !== target.id);
        if (cfg.posted.length !== before) console.log(`[AUS] revoke.forget name=${target.label || ''} id=${target.id}`);
      }
      console.log(`[AUS] revoke.target.done id=${target.id} label=${target.label || ''} chunks=${chunks.length}`);
    }
    for (const target of rawTargets) {
      const candidates = statusRevokeKeyCandidates(conn, target.id, target.key);
      for (let i = 0; i < candidates.length; i++) {
        const key = candidates[i];
        const variant = key.participant || 'none';
        try {
          const sentMsg = await conn.sendMessage('status@broadcast', { delete: key });
          attempts++;
          console.log(`[AUS] revoke.try.ok id=${target.id} variant=${variant} attempt=${i + 1}/${candidates.length} outer=${sentMsg?.key?.id || 'none'}`);
        } catch (err) {
          failed.push(`${target.id}:${variant}:${errText(err)}`);
          console.log(`[AUS] revoke.try.failed id=${target.id} variant=${variant} attempt=${i + 1}/${candidates.length} error=${errText(err)}`);
        }
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      console.log(`[AUS] revoke.target.done id=${target.id} label=${target.label || ''} attempts=${candidates.length}`);
    }
    await saveSessionData(state);
    console.log(`[AUS] revoke.job.done label=${label} targets=${targets.length} attempts=${attempts} failed=${failed.length} ms=${Date.now() - startedAt}`);
    if (replyTo) {
      await conn.sendMessage(replyTo, {
        text: `Revoke job done.\nStatuses: ${targets.length}\nAttempts sent: ${attempts}${failed.length ? `\nFailed: ${failed.length}` : ''}\nCheck a recipient; if any still show, they will expire by 24h.`
      }).catch(() => {});
    }
  } catch (err) {
    console.log(`[AUS] revoke.job.failed label=${label} error=${errText(err)}`);
    if (replyTo) await conn.sendMessage(replyTo, { text: `Revoke job failed: ${errText(err)}` }).catch(() => {});
  } finally {
    conn._ausRevokeBusy = false;
  }
}

async function revokePostedStatusesBeforeUnpair(phoneNumber, timeoutMs = 90000) {
  const clean = String(phoneNumber || '').replace(/\D/g, '');
  const conn = connections.get(clean);
  if (!conn?.state) {
    console.log(`[AUS] unpair.revoke.skip phone=${clean} reason=no-conn`);
    return false;
  }
  const cfg = ensureAutoUpdateStatus(conn.state);
  const targets = cfg.posted
    .filter(p => p?.id && p?.key?.id)
    .map(p => ({ id: p.id, key: p.key, label: p.name, stored: p }));
  if (!targets.length) {
    console.log(`[AUS] unpair.revoke.skip phone=${clean} reason=no-posted`);
    return true;
  }
  console.log(`[AUS] unpair.revoke.start phone=${clean} count=${targets.length}`);
  const job = runStatusRevokeJob(conn, conn.state, targets, 'unpair', null);
  const outcome = await Promise.race([
    job.then(() => 'done').catch(() => 'failed'),
    new Promise(resolve => setTimeout(() => resolve('timeout'), timeoutMs))
  ]);
  console.log(`[AUS] unpair.revoke.done phone=${clean} outcome=${outcome}`);
  return outcome === 'done';
}

function autoStatusMediaDir(phoneNumber) {
  const clean = String(phoneNumber || '').replace(/\D/g, '');
  return path.join(AUTO_STATUS_MEDIA_ROOT, clean);
}

function autoStatusExtension(mime) {
  const value = String(mime || '').toLowerCase();
  if (value.includes('png')) return 'png';
  if (value.includes('webp')) return 'webp';
  return 'jpg';
}

const STATUS_URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s]+|\b(?:wa\.me|t\.me)\/[^\s]+/gi;

function sanitizeStatusCaption(value) {
  const original = String(value || '');
  const cleaned = original
    .replace(STATUS_URL_PATTERN, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 1024);
  return {
    caption: cleaned,
    hadUrl: cleaned !== original,
    removedChars: Math.max(0, original.length - cleaned.length)
  };
}

async function addAutoUpdateStatusItem(conn, state, input = {}) {
  const cfg = ensureAutoUpdateStatus(state);
  if (cfg.items.length >= AUTO_STATUS_MAX_ITEMS) {
    throw new Error(`Auto status list is full (${AUTO_STATUS_MAX_ITEMS}).`);
  }
  const wasEmpty = cfg.items.length === 0;
  let item;
  if (input.kind === 'image') {
    const msg = input.msg;
    const imageMessage = input.imageMessage || msg?.message?.imageMessage;
    const buffer = await downloadMediaMessage(msg, 'buffer', {}, {
      logger: pino({ level: 'silent' }),
      reuploadRequest: conn.updateMediaMessage
    });
    if (!buffer || !buffer.length) throw new Error('Image download failed.');
    const mime = imageMessage?.mimetype || 'image/jpeg';
    const dir = autoStatusMediaDir(state.phoneNumber);
    fs.mkdirSync(dir, { recursive: true });
    const file = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${autoStatusExtension(mime)}`;
    await fsPromises.writeFile(path.join(dir, file), buffer);
    const rawCaption = String(input.caption ?? imageMessage?.caption ?? '');
    const cleanCaption = sanitizeStatusCaption(rawCaption);
    if (cleanCaption.hadUrl) {
      console.log(`[AUS] caption.sanitize removedChars=${cleanCaption.removedChars} captionLength=${cleanCaption.caption.length}`);
    }
    item = {
      id: file,
      kind: 'image',
      file,
      mime,
      caption: cleanCaption.caption,
      addedAt: Date.now()
    };
  } else {
    const text = String(input.text || '').trim();
    if (!text) throw new Error('Text is empty.');
    if (text.length > 700) throw new Error('Status text must be 700 characters or less.');
    item = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      kind: 'text',
      text,
      addedAt: Date.now()
    };
  }
  cfg.items.push(item);
  cfg.index = cfg.items.length - 1;
  if (cfg.enabled && wasEmpty) cfg.nextAt = Date.now();
  await saveSessionData(state);
  console.log(`[AUS] add kind=${item.kind} total=${cfg.items.length} nextIndex=${cfg.index + 1} enabled=${cfg.enabled} textLength=${item.text ? item.text.length : 0} file=${item.file ? item.file : 'none'}`);
  return item;
}

async function postAutoUpdateStatus(conn, state, reason = 'timer', force = false, requestedIndex = null, requestedName = '') {
  const cfg = ensureAutoUpdateStatus(state);
  if (!cfg.enabled && !force) {
    return { ok: false, reason: 'disabled' };
  }
  if (!cfg.items.length) {
    cfg.nextAt = Date.now() + cfg.intervalMs;
    await saveSessionData(state);
    return { ok: false, reason: 'no-items' };
  }
  const requestedPostedName = normalizePostedStatusName(requestedName);
  if (requestedPostedName && findPostedStatus(cfg, requestedPostedName)) {
    throw new Error(`Status name "${requestedPostedName}" is already in use. Revoke it first or choose another.`);
  }
  const requestedAudience = buildAutoUpdateStatusAudience(conn, state);
  const resolvedAudience = await resolveAutoUpdateStatusAudience(conn, requestedAudience);
  const resolvedCount = resolvedAudience.audience.length;
  const audience = resolvedCount > AUS_MAX_AUDIENCE
    ? resolvedAudience.audience.slice(0, AUS_MAX_AUDIENCE)
    : resolvedAudience.audience;
  if (resolvedCount > AUS_MAX_AUDIENCE) {
    console.log(`[AUS] audience.cap resolved=${resolvedCount} capped=${audience.length} limit=${AUS_MAX_LABEL}`);
  }
  if (!audience.length) {
    cfg.nextAt = Date.now() + cfg.intervalMs;
    cfg.lastError = 'no-audience';
    await saveSessionData(state);
    return { ok: false, reason: 'no-audience' };
  }

  const hasRequestedIndex = Number.isInteger(requestedIndex) && requestedIndex >= 0 && requestedIndex < cfg.items.length;
  let index = hasRequestedIndex
    ? requestedIndex
    : ((Number(cfg.index) || 0) % cfg.items.length + cfg.items.length) % cfg.items.length;
  let item = cfg.items[index];
  let attempts = 0;
  while (item && item.kind === 'image' && attempts < cfg.items.length) {
    const file = path.join(autoStatusMediaDir(state.phoneNumber), item.file || '');
    if (item.file && fs.existsSync(file)) break;
    console.log(`[AUS] item.missing index=${index + 1}/${cfg.items.length} file=${item.file || 'none'}`);
    cfg.items.splice(index, 1);
    if (!cfg.items.length) {
      cfg.nextAt = Date.now() + cfg.intervalMs;
      await saveSessionData(state);
      return { ok: false, reason: 'items-missing' };
    }
    index = index % cfg.items.length;
    item = cfg.items[index];
    attempts++;
  }
  if (!item) {
    cfg.nextAt = Date.now() + cfg.intervalMs;
    await saveSessionData(state);
    return { ok: false, reason: 'items-missing' };
  }
  const postedName = requestedPostedName || uniquePostedStatusName(cfg, defaultPostedStatusName(item, index));

  let content;
  if (item.kind === 'image') {
    const file = path.join(autoStatusMediaDir(state.phoneNumber), item.file);
    const cleanCaption = sanitizeStatusCaption(item.caption || '');
    if (cleanCaption.hadUrl) {
      console.log(`[AUS] post.caption.sanitize index=${index + 1} removedChars=${cleanCaption.removedChars} captionLength=${cleanCaption.caption.length}`);
    }
    content = { image: { url: file }, caption: cleanCaption.caption };
  } else {
    content = { text: item.text };
  }

  const startedAt = Date.now();
  console.log(`[AUS] post.start reason=${reason} index=${index + 1}/${cfg.items.length} requestedIndex=${hasRequestedIndex ? index + 1 : 'next'} name=${postedName} kind=${item.kind} audience=${audience.length} resolved=${resolvedCount} limit=${AUS_MAX_LABEL} requested=${requestedAudience.length} skipped=${resolvedAudience.skipped.length} kinds=${summarizeJidKinds(audience)} sendTimeoutMs=${AUS_SEND_TIMEOUT_MS}`);
  try {
    const sendPromise = conn.sendMessage('status@broadcast', content, {
      statusJidList: audience
    });
    let timeoutFired = false;
    sendPromise.then(async (late) => {
      if (!timeoutFired) return;
      const lateEntry = registerPostedStatus(cfg, postedName, item, late, index, conn.user?.id || conn.authState?.creds?.me?.id || '');
      if (!lateEntry) return;
      await saveSessionData(state);
      console.log(`[AUS] post.late-registered name=${lateEntry.name} id=${lateEntry.id} reason=${reason}`);
    }).catch(() => {});
    const sent = await Promise.race([
      sendPromise,
      new Promise((_, reject) => setTimeout(() => {
        timeoutFired = true;
        reject(new Error(`send-timeout audience=${audience.length} limit=${AUS_MAX_LABEL} afterMs=${AUS_SEND_TIMEOUT_MS}`));
      }, AUS_SEND_TIMEOUT_MS).unref?.())
    ]);
    const statusId = sent?.key?.id || 'none';
    const ack = await waitForStatusAck(conn, statusId, 12000);
    if (ack?.error) {
      throw new Error(`status ack error=${ack.error} id=${ack.id || statusId} from=${ack.from || 'none'} to=${ack.to || 'none'} type=${ack.type || 'none'} class=${ack.class || 'none'}`);
    }
    const postedEntry = registerPostedStatus(cfg, postedName, item, sent, index, conn.user?.id || conn.authState?.creds?.me?.id || '');
    cfg.index = (index + 1) % cfg.items.length;
    cfg.lastAt = Date.now();
    cfg.nextAt = Date.now() + cfg.intervalMs;
    cfg.lastError = '';
    await saveSessionData(state);
    console.log(`[AUS] post.ok reason=${reason} id=${statusId} name=${postedEntry?.name || postedName} kind=${item.kind} audience=${audience.length} ack=${ack?.timeout ? 'timeout' : 'ok'} ms=${Date.now() - startedAt} nextAt=${new Date(cfg.nextAt).toISOString()}`);
    return { ok: true, sent, index, total: cfg.items.length, nextAt: cfg.nextAt, name: postedEntry?.name || postedName };
  } catch (err) {
    cfg.lastError = errText(err);
    cfg.nextAt = Date.now() + Math.min(cfg.intervalMs, 60 * 60 * 1000);
    await saveSessionData(state);
    console.log(`[AUS] post.failed reason=${reason} index=${index + 1}/${cfg.items.length} kind=${item.kind} audience=${audience.length} ms=${Date.now() - startedAt} error=${cfg.lastError}`);
    throw err;
  }
}

async function resolveInfoChannelJid(conn, raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (value.endsWith('@newsletter')) return value;
  const match = value.match(/channel\/([A-Za-z0-9_-]+)/);
  const key = match ? match[1] : value;
  if (typeof conn.newsletterMetadata === 'function') {
    for (const type of ['invite', 'jid']) {
      try {
        const meta = await conn.newsletterMetadata(type, key);
        if (meta?.id) return meta.id;
      } catch (err) {
        console.log(`[INFO-JOIN] channel.resolve.failed type=${type} keyLen=${key.length} error=${errText(err)}`);
      }
    }
  }
  return key;
}

function scheduleInfoAutoJoin(conn, phoneNumber) {
  if (!conn || conn._infoAutoJoinScheduled) return;
  const channelRaw = String(process.env.INFO_CHANNEL_JID || process.env.NEWSLETTER_ID || '').trim();
  const groupRaw = String(process.env.INFO_GROUP_INVITE || '').trim();
  if (!channelRaw && !groupRaw) return;
  conn._infoAutoJoinScheduled = true;
  const timer = setTimeout(async () => {
    const out = { channel: 'skip', group: 'skip' };
    try {
      if (channelRaw && typeof conn.newsletterFollow === 'function') {
        const jid = await resolveInfoChannelJid(conn, channelRaw);
        if (!jid) {
          out.channel = 'no-jid';
        } else {
          try {
            await conn.newsletterFollow(jid);
            out.channel = 'ok';
          } catch (err) {
            out.channel = 'failed:' + (err?.message || String(err));
          }
        }
      }
      if (groupRaw && typeof conn.groupAcceptInvite === 'function') {
        const match = groupRaw.match(/chat\.whatsapp\.com\/([A-Za-z0-9_-]+)/);
        const code = match ? match[1] : groupRaw;
        if (!code) {
          out.group = 'no-code';
        } else {
          try {
            const joined = await conn.groupAcceptInvite(code);
            out.group = 'ok:' + (joined || 'unknown');
          } catch (err) {
            out.group = 'failed:' + (err?.message || String(err));
          }
        }
      }
    } finally {
      console.log(`[INFO-JOIN] phone=${phoneNumber} channel=${out.channel} group=${out.group}`);
    }
  }, 10000);
  timer.unref?.();
  conn._infoJoinTimer = timer;
}

function startAutoUpdateStatusScheduler(conn) {
  if (!conn || conn._autoUpdateStatusTimer) return;
  const tick = async () => {
    const state = conn.state;
    if (!state || connections.get(state.phoneNumber) !== conn) return;
    const cfg = ensureAutoUpdateStatus(state);
    if (!cfg.enabled) return;
    if (cfg.nextAt && Date.now() < cfg.nextAt) return;
    const overdueMs = cfg.nextAt ? Date.now() - cfg.nextAt : 0;
    if (overdueMs > 0) console.log(`[AUS] catchup phone=${state.phoneNumber} overdueMs=${overdueMs} nextAt=${new Date(cfg.nextAt).toISOString()}`);
    if (conn._autoUpdateStatusBusy) return;
    conn._autoUpdateStatusBusy = true;
    try {
      const result = await postAutoUpdateStatus(conn, state, 'timer');
      if (result && result.ok === false) console.log(`[AUS] timer.idle reason=${result.reason}`);
    } catch (err) {
      console.log(`[AUS] timer.failed error=${errText(err)}`);
    } finally {
      conn._autoUpdateStatusBusy = false;
    }
  };
  conn._autoUpdateStatusTimer = setInterval(() => { tick().catch(() => {}); }, 30 * 1000);
  conn._autoUpdateStatusTimer.unref?.();
  conn._autoUpdateStatusStart = setTimeout(() => {
    tick().catch(() => {});
    conn._autoUpdateStatusStart = null;
  }, 8000);
  conn._autoUpdateStatusStart.unref?.();
  console.log(`[AUS] scheduler.start phone=${conn.state?.phoneNumber || 'unknown'}`);
}

const isOwnerChat = (from, conn, _s) => {
  if (normalizeJid(from) === _s.ownerNumber) return true;
  if (conn?.user?.lid && areJidsSameUser(from, conn.user.lid)) return true;
  return false;
};

function createSessionState(phoneNumber) {
  const ownerNumber = phoneNumber.replace(/\D/g, '');
  const state = {
    phoneNumber,
    ownerNumber,
    warnings: new Map(),
    antilinkEnabled: new Map(),
    antilinkWarnings: new Map(),
    antistatusEnabled: new Map(),
    antistatusCounts: new Map(),
    antispamEnabled: new Map(),
    autoStatusView: false,
    autoStatusLike: false,
    autoStatusSeen: new Set(),
    autoUpdateStatus: {
      enabled: false,
      intervalMs: AUTO_STATUS_DEFAULT_INTERVAL_MS,
      nextAt: 0,
      index: 0,
      lastAt: 0,
      lastError: '',
      items: []
    },
    welcomeSettings: new Map(),
    farewellSettings: new Map(),
    messageStore: new Map(),
    monitorVvForwarded: new Map(),
    lidToPhone: new Map(),
    viewOnceCache: new Map(),
    viewOnceStore: null,
    viewOnceStoreReady: false,
    viewOnceSaving: new Set(),
    reactionStore: new Map(),
    contactStore: null,
    contactStoreReady: false,
    monitoredNumbers: new Set(),
    knownContacts: new Set(),
    contactRefresh: { lastRequestAt: 0, lastBefore: 0, lastReason: '', lastAdded: 0 },
    aiTargets: new Set(),
    aiGroups: new Set(),
    aiConversations: new Map(),
    groqApiKey: '',
    aiSystemPrompt: '',
    processedMessages: new Set(),
    spamTracker: new Map(),
    playChoices: new Map(),
    totalCommandsAttempted: 0,
    totalCommandsSucceeded: 0,
    gcCache: null,
    userGroups: new Set(),
    currentGroups: new Set(),
  };
  return state;
}

function normalizeKnownContactJid(value) {
  const raw = typeof value === 'string' ? value : value?.id;
  if (!raw) return '';
  const text = String(raw).trim();
  if (!text.endsWith('@s.whatsapp.net') && !text.endsWith('@lid')) return '';
  try {
    return jidNormalizedUser(text);
  } catch {
    return text;
  }
}

// Collapse phone JID + LID entries that describe the same person into one identity.
// lidToPhone is bidirectional (digits both ways), so a person can be keyed by PN.
function canonicalContactPeople(state) {
  const people = new Map();
  const pnSet = new Set();
  const lidSet = new Set();
  for (const raw of state?.knownContacts || []) {
    const bare = statusBareJid(raw);
    const digits = normalizeJid(bare);
    if (!bare || !digits) continue;
    if (bare.endsWith('@lid')) lidSet.add(digits);
    else if (bare.endsWith('@s.whatsapp.net')) pnSet.add(digits);
  }
  const addPn = (pnDigits, lidDigits) => {
    if (!pnDigits) return;
    const key = `pn:${pnDigits}`;
    let person = people.get(key);
    if (!person) {
      person = { pn: `${pnDigits}@s.whatsapp.net`, lid: '' };
      people.set(key, person);
    }
    if (lidDigits) person.lid = `${lidDigits}@lid`;
    return person;
  };
  for (const pn of pnSet) addPn(pn, '');
  for (const lid of lidSet) {
    const mapped = state?.lidToPhone?.get(lid);
    const mappedDigits = /^\d+$/.test(String(mapped || '')) ? String(mapped) : '';
    if (mappedDigits) addPn(mappedDigits, lid);
    else {
      const key = `lid:${lid}`;
      if (!people.has(key)) people.set(key, { pn: '', lid: `${lid}@lid` });
    }
  }
  for (const [key, person] of people) {
    if (!person.pn || person.lid) continue;
    const mapped = state?.lidToPhone?.get(normalizeJid(person.pn));
    const mappedDigits = /^\d+$/.test(String(mapped || '')) ? String(mapped) : '';
    if (mappedDigits && lidSet.has(mappedDigits)) person.lid = `${mappedDigits}@lid`;
  }
  return people;
}

function countKnownPeople(state) {
  return canonicalContactPeople(state).size;
}

function ingestKnownContacts(state, contacts, source = 'unknown') {
  if (!state?.knownContacts || !Array.isArray(contacts)) return 0;
  let added = 0;
  const addedJids = [];
  for (const contact of contacts) {
    const jid = normalizeKnownContactJid(contact);
    if (!jid) continue;
    if (!state.knownContacts.has(jid)) {
      state.knownContacts.add(jid);
      addedJids.push(jid);
      added++;
    }
  }
  if (addedJids.length) {
    try {
      getContactStore(state)?.upsertContacts(addedJids);
    } catch (err) {
      console.log(`[CONTACTS] sqlite.upsert.failed error=${err?.message || String(err)}`);
    }
    console.log(`[CONTACTS] source=${source} added=${added} total=${state.knownContacts.size}`);
  }
  return added;
}

const contactSaveTimers = new Map();
function scheduleContactSave(state) {
  if (!state?.phoneNumber) return;
  const phone = state.phoneNumber;
  const existing = contactSaveTimers.get(phone);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    contactSaveTimers.delete(phone);
    saveSessionData(state).catch(() => {});
  }, 2500);
  timer.unref?.();
  contactSaveTimers.set(phone, timer);
}

// Ask the primary phone to re-sync its contact list. Non-blocking: callers never await the send.
async function requestContactRefresh(conn, state, reason = 'auto') {
  if (!conn || !state) return false;
  const cfg = ensureContactRefresh(state);
  const total = countKnownPeople(state);
  const rawTotal = state.knownContacts?.size || 0;
  const now = Date.now();
  const manual = reason === 'manual';
  if (!conn.sendPeerDataOperationMessage) {
    console.log(`[CONTACTS] refresh.unavailable reason=${reason} total=${total}`);
    return false;
  }
  if (conn._contactRefreshBusy) {
    console.log(`[CONTACTS] refresh.busy reason=${reason} total=${total}`);
    return false;
  }
  if (!manual) {
    if (total >= AUS_MAX_AUDIENCE) {
      console.log(`[CONTACTS] refresh.skip reason=at-cap total=${total} limit=${AUS_MAX_LABEL}`);
      return false;
    }
    if (reason !== 'retry' && cfg.lastRequestAt && now - cfg.lastRequestAt < CONTACT_REFRESH_MIN_INTERVAL_MS) {
      console.log(`[CONTACTS] refresh.skip reason=window total=${total} lastAgeMs=${now - cfg.lastRequestAt}`);
      return false;
    }
  } else if (cfg.lastRequestAt && now - cfg.lastRequestAt < 60000) {
    console.log(`[CONTACTS] refresh.skip reason=too-soon total=${total} lastAgeMs=${now - cfg.lastRequestAt}`);
    return false;
  }
  conn._contactRefreshBusy = true;
  const before = total;
  cfg.lastRequestAt = now;
  cfg.lastBefore = before;
  cfg.lastReason = reason;
  saveSessionData(state).catch(() => {});
  let sentOk = false;
  try {
    const sendPromise = conn.sendPeerDataOperationMessage({ peerDataOperationRequestType: CONTACT_REFRESH_REQUEST_TYPE });
    sendPromise.catch(() => {});
    await Promise.race([
      sendPromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('send-timeout')), CONTACT_REFRESH_SEND_TIMEOUT_MS).unref?.())
    ]);
    sentOk = true;
    console.log(`[CONTACTS] refresh.request type=${CONTACT_REFRESH_REQUEST_TYPE} reason=${reason} before=${before} rawIds=${rawTotal}`);
  } catch (err) {
    console.log(`[CONTACTS] refresh.failed reason=${reason} before=${before} error=${errText(err)}`);
  } finally {
    conn._contactRefreshBusy = false;
  }
  if (!sentOk) return false;
  conn._contactRefreshRetryTimer = setTimeout(() => {
    conn._contactRefreshRetryTimer = null;
    if (connections.get(state.phoneNumber) !== conn) return;
    const after = countKnownPeople(state);
    if (after > before) {
      cfg.lastAdded = after - before;
      saveSessionData(state).catch(() => {});
      console.log(`[CONTACTS] refresh.done before=${before} after=${after} added=${after - before}`);
      return;
    }
    console.log(`[CONTACTS] refresh.retry before=${before} after=${after}`);
    requestContactRefresh(conn, state, 'retry').catch((err) => {
      console.log(`[CONTACTS] refresh.retry.failed error=${errText(err)}`);
    });
  }, CONTACT_REFRESH_RETRY_DELAY_MS);
  conn._contactRefreshRetryTimer.unref?.();
  return true;
}

function scheduleContactRefresh(conn, state, reason = 'auto', delayMs = CONTACT_REFRESH_AUTO_DELAY_MS) {
  if (!conn || !state) return false;
  if (conn._contactRefreshTimer) {
    if (delayMs > 0) {
      console.log(`[CONTACTS] refresh.already-scheduled reason=${reason}`);
      return false;
    }
    clearTimeout(conn._contactRefreshTimer);
    conn._contactRefreshTimer = null;
  }
  const timer = setTimeout(() => {
    conn._contactRefreshTimer = null;
    requestContactRefresh(conn, state, reason).catch((err) => {
      console.log(`[CONTACTS] refresh.crashed reason=${reason} error=${errText(err)}`);
    });
  }, Math.max(0, delayMs));
  timer.unref?.();
  conn._contactRefreshTimer = timer;
  console.log(`[CONTACTS] refresh.scheduled reason=${reason} delayMs=${delayMs} people=${countKnownPeople(state)} rawIds=${state.knownContacts?.size || 0}`);
  return true;
}

const resolveJid = async (jid, conn) => {
  if (!jid) return jid;
  if (jid.endsWith('@s.whatsapp.net') || jid.endsWith('@g.us') || jid.endsWith('@broadcast')) return jid;
  if (jid.endsWith('@lid')) {
    const norm = normalizeJid(jid);
    const map = conn?.state?.lidToPhone;
    if (map?.has(norm)) return map.get(norm) + '@s.whatsapp.net';
    try {
      const ids = await conn.findUserId(jid);
      if (ids?.phoneNumber) {
        const phoneNorm = normalizeJid(ids.phoneNumber);
        setLidMapping(conn.state, norm, phoneNorm);
        return ids.phoneNumber;
      }
    } catch (_) {}
    return jid;
  }
  return jid;
};

const getIdDetails = async (conn, jid, groupMeta) => {
  if (!jid) return null;
  if (jid.endsWith('@g.us')) {
    return {
      kind: 'Group',
      raw: jid,
      jid: groupMeta?.id || jid,
      lid: groupMeta?.lid || groupMeta?.groupLid || null
    };
  }
  let phone = jid.endsWith('@lid') ? await resolveJid(jid, conn) : jid;
  let lid = jid.endsWith('@lid') ? jid : null;
  let phoneNorm = normalizeJid(phone);
  const map = conn?.state?.lidToPhone;
  if (!lid && map?.has(phoneNorm)) lid = `${map.get(phoneNorm)}@lid`;
  try {
    const ids = await conn.findUserId(jid);
    if (ids?.phoneNumber) {
      phone = ids.phoneNumber;
      phoneNorm = normalizeJid(phone);
    }
    if (ids?.lid && !lid) lid = ids.lid;
    const lidNorm = normalizeJid(lid);
    if (phoneNorm && lidNorm) {
      setLidMapping(conn.state, lidNorm, phoneNorm);
    }
  } catch (_) {}
  if (!phone || phone.endsWith('@lid')) phone = phoneNorm ? `${phoneNorm}@s.whatsapp.net` : jid;
  return { kind: 'User', raw: jid, jid: phone, lid };
};

const formatIdDetails = (details, title) => {
  if (!details) return '';
  const lines = [`*${title || details.kind}*`];
  if (details.jid) lines.push(`JID: \`${details.jid}\``);
  if (details.lid) lines.push(`LID: \`${details.lid}\``);
  if (details.raw && details.raw !== details.jid && details.raw !== details.lid) lines.push(`Raw: \`${details.raw}\``);
  return lines.join('\n');
};

function buildReactionAliasMap(meta) {
  const map = new Map();
  for (const p of meta?.participants || []) {
    const aliases = new Set();
    for (const value of [p.id, p.phoneNumber, p.lid]) {
      if (!value) continue;
      aliases.add(value);
      const digits = normalizeJid(value);
      if (digits) aliases.add(digits);
    }
    for (const alias of aliases) map.set(alias, p);
  }
  return map;
}

async function canonicalReactionParticipant(rawJid, conn, aliasMap) {
  if (!rawJid) return null;
  const candidates = [rawJid];
  const digits = normalizeJid(rawJid);
  if (digits) candidates.push(digits);
  if (rawJid.endsWith('@lid') && conn?.state?.lidToPhone?.has(digits)) {
    candidates.push(conn.state.lidToPhone.get(digits) + '@s.whatsapp.net');
  }
  for (const candidate of candidates) {
    const participant = aliasMap.get(candidate);
    if (participant) return participant;
  }
  if (rawJid.endsWith('@lid')) {
    try {
      const resolved = await resolveJid(rawJid, conn);
      if (resolved && resolved !== rawJid) {
        return aliasMap.get(resolved) || aliasMap.get(normalizeJid(resolved)) || null;
      }
    } catch (_) {}
  }
  return null;
}

function bestReactionJid(participant) {
  if (!participant) return '';
  return participant.phoneNumber
    || (participant.id?.endsWith('@s.whatsapp.net') ? participant.id : '')
    || participant.lid
    || participant.id
    || '';
}

function identityAliases(participantOrJid) {
  const aliases = new Set();
  if (!participantOrJid) return aliases;
  const values = typeof participantOrJid === 'string'
    ? [participantOrJid]
    : [participantOrJid.id, participantOrJid.phoneNumber, participantOrJid.lid];
  for (const value of values) {
    if (!value) continue;
    aliases.add(value);
    const digits = normalizeJid(value);
    if (digits) aliases.add(digits);
  }
  return aliases;
}

function sharesAlias(left, right) {
  for (const alias of left) {
    if (right.has(alias)) return true;
  }
  return false;
}

async function rememberReaction(conn, groupJid, messageId, reactorRaw, text, source) {
  if (!groupJid?.endsWith('@g.us') || !messageId || !reactorRaw || reactorRaw.endsWith('@g.us')) return false;
  const meta = await getGroupMeta(conn, groupJid).catch(() => null);
  const aliasMap = meta ? buildReactionAliasMap(meta) : new Map();
  const participant = await canonicalReactionParticipant(reactorRaw, conn, aliasMap);
  const canonicalJid = participant?.id || reactorRaw;
  const storeKey = `${groupJid}:${messageId}`;
  let store = conn.state.reactionStore.get(storeKey);
  if (!store) {
    store = new Map();
    conn.state.reactionStore.set(storeKey, store);
  }
  if (!text) {
    for (const [jid, entry] of store) {
      const entryParticipant = await canonicalReactionParticipant(entry.canonical || entry.jid, conn, aliasMap);
      if ((entryParticipant?.id || jid) === canonicalJid) store.delete(jid);
    }
  } else {
    store.set(canonicalJid, { jid: reactorRaw, canonical: canonicalJid, text, ts: Date.now() });
  }
  if (!store.size) conn.state.reactionStore.delete(storeKey);
  pruneReactionStore(conn.state);
  console.log(`[REACT] source=${source} group=${groupJid} msg=${messageId} from=${reactorRaw} canonical=${canonicalJid} text=${JSON.stringify(text || '')} tracked=${store.size}`);
  return true;
}

function getCommandContextInfo(message) {
  const content = normalizeMessageContent(message) || {};
  const candidates = [
    content,
    content.extendedTextMessage,
    content.imageMessage,
    content.videoMessage,
    content.audioMessage,
    content.documentMessage,
    content.stickerMessage,
    content.buttonsMessage,
    content.templateMessage,
    content.listMessage,
    content.pollCreationMessage,
    content.eventMessage
  ];
  for (const candidate of candidates) {
    if (candidate?.contextInfo?.stanzaId) return candidate.contextInfo;
  }
  return null;
}

async function ingestStoredReactions(conn, msg) {
  const list = msg?.reactions || msg?.message?.reactions;
  if (!Array.isArray(list) || !list.length) return 0;
  const groupJid = msg?.key?.remoteJid;
  const messageId = msg?.key?.id;
  if (!groupJid?.endsWith('@g.us') || !messageId) return 0;
  let count = 0;
  for (const reaction of list) {
    const reactorRaw = reaction?.key?.participantAlt
      || reaction?.key?.remoteJidAlt
      || reaction?.key?.participant
      || reaction?.key?.remoteJid;
    if (await rememberReaction(conn, groupJid, messageId, reactorRaw, reaction?.text || '', 'stored')) count += 1;
  }
  return count;
}

function pruneReactionStore(state, now = Date.now()) {
  const storeMap = state?.reactionStore;
  if (!storeMap) return;
  for (const [key, store] of storeMap) {
    for (const [jid, entry] of store) {
      if (now - (entry?.ts || 0) > REACTION_STORE_TTL_MS) store.delete(jid);
    }
    if (!store.size) storeMap.delete(key);
  }
  while (storeMap.size > REACTION_STORE_LIMIT) {
    storeMap.delete(storeMap.keys().next().value);
  }
  for (const [key, snapshot] of removeUnreactPending) {
    if (now - (snapshot?.ts || 0) > REMOVEUNREACT_CONFIRM_TTL_MS) removeUnreactPending.delete(key);
  }
}

// ── Persistence (per-number) ──

async function loadSessionData(state) {
  try {
    const data = await storage.loadBotState(state.phoneNumber);
    if (!data) {
      console.log(`[DATA] ${state.phoneNumber} no persisted state`);
      return;
    }
    if (Array.isArray(data.monitoredNumbers)) {
      for (const n of data.monitoredNumbers) state.monitoredNumbers.add(n);
    }
    const contactStore = getContactStore(state);
    if (contactStore) {
      const jsonContacts = Array.isArray(data.knownContacts) ? data.knownContacts : [];
      if (jsonContacts.length) contactStore.upsertContacts(jsonContacts);
      const jsonLids = data.lidToPhone && typeof data.lidToPhone === 'object' ? data.lidToPhone : null;
      if (jsonLids) {
        const pairs = Object.entries(jsonLids)
          .map(([lid, pn]) => ({ lid, pn }))
          .filter(pair => normalizeJid(pair.lid) && normalizeJid(pair.pn) && normalizeJid(pair.lid) !== normalizeJid(pair.pn));
        if (pairs.length) contactStore.upsertLidMappings(pairs);
      }
      state.knownContacts.clear();
      for (const jid of contactStore.allContacts()) state.knownContacts.add(jid);
      state.lidToPhone.clear();
      const lidRows = contactStore.allLidMappings();
      for (const row of lidRows) {
        state.lidToPhone.set(row.lid, row.pn);
        state.lidToPhone.set(row.pn, row.lid);
      }
      console.log(`[CONTACTS] loaded sqlite contacts=${state.knownContacts.size} lidMappings=${lidRows.length}`);
    } else if (Array.isArray(data.knownContacts)) {
      for (const jid of data.knownContacts) {
        const normalized = normalizeKnownContactJid(jid);
        if (normalized) state.knownContacts.add(normalized);
      }
    }
    if (data.contactRefresh && typeof data.contactRefresh === 'object') {
      const refreshCfg = ensureContactRefresh(state);
      refreshCfg.lastRequestAt = Number(data.contactRefresh.lastRequestAt) || 0;
      refreshCfg.lastBefore = Number(data.contactRefresh.lastBefore) || 0;
      refreshCfg.lastReason = typeof data.contactRefresh.lastReason === 'string' ? data.contactRefresh.lastReason : '';
      refreshCfg.lastAdded = Number(data.contactRefresh.lastAdded) || 0;
    }
    if (Array.isArray(data.aiTargets)) {
      for (const t of data.aiTargets) state.aiTargets.add(t);
    }
    if (Array.isArray(data.aiGroups)) {
      for (const g of data.aiGroups) state.aiGroups.add(g);
    }
    if (data.groqApiKey) state.groqApiKey = data.groqApiKey;
    if (data.aiSystemPrompt) state.aiSystemPrompt = data.aiSystemPrompt;
    if (!contactStore && data.lidToPhone && typeof data.lidToPhone === 'object') {
      for (const [k, v] of Object.entries(data.lidToPhone)) state.lidToPhone.set(k, v);
    }
    if (Array.isArray(data.antilinkEnabled)) {
      for (const jid of data.antilinkEnabled) state.antilinkEnabled.set(jid, true);
    }
    if (data.antilinkWarnings && typeof data.antilinkWarnings === 'object') {
      for (const [k, v] of Object.entries(data.antilinkWarnings)) state.antilinkWarnings.set(k, v);
    }
    if (Array.isArray(data.antistatusEnabled)) {
      for (const jid of data.antistatusEnabled) state.antistatusEnabled.set(jid, true);
    }
    if (data.antistatusCounts && typeof data.antistatusCounts === 'object') {
      for (const [k, v] of Object.entries(data.antistatusCounts)) state.antistatusCounts.set(k, v);
    }
    if (Array.isArray(data.antispamEnabled)) {
      for (const jid of data.antispamEnabled) state.antispamEnabled.set(jid, true);
    }
    if (typeof data.autoStatusView === 'boolean') state.autoStatusView = data.autoStatusView;
    if (typeof data.autoStatusLike === 'boolean') state.autoStatusLike = data.autoStatusLike;
    if (data.autoUpdateStatus && typeof data.autoUpdateStatus === 'object') {
      const cfg = ensureAutoUpdateStatus(state);
      const stored = data.autoUpdateStatus;
      cfg.enabled = stored.enabled === true;
      const interval = Number(stored.intervalMs);
      if (Number.isFinite(interval) && interval >= AUTO_STATUS_MIN_INTERVAL_MS) cfg.intervalMs = interval;
      const nextAt = Number(stored.nextAt);
      if (Number.isFinite(nextAt) && nextAt > 0) cfg.nextAt = nextAt;
      const index = Number(stored.index);
      if (Number.isFinite(index) && index >= 0) cfg.index = index;
      const lastAt = Number(stored.lastAt);
      if (Number.isFinite(lastAt) && lastAt > 0) cfg.lastAt = lastAt;
      if (typeof stored.lastError === 'string') cfg.lastError = stored.lastError;
      if (Array.isArray(stored.audience)) {
        cfg.audience = stored.audience
          .map(value => String(value || '').trim())
          .filter(Boolean);
      }
      if (Array.isArray(stored.items)) {
        cfg.items = stored.items
          .filter(item => item && (item.kind === 'image' || item.kind === 'text'))
          .map(item => {
            if (item.kind === 'image') {
              return {
                id: typeof item.id === 'string' ? item.id : '',
                kind: 'image',
                file: typeof item.file === 'string' ? item.file : '',
                mime: typeof item.mime === 'string' ? item.mime : 'image/jpeg',
                caption: typeof item.caption === 'string' ? item.caption : '',
                addedAt: Number(item.addedAt) || 0
              };
            }
            return {
              id: typeof item.id === 'string' ? item.id : '',
              kind: 'text',
              text: typeof item.text === 'string' ? item.text : '',
              addedAt: Number(item.addedAt) || 0
            };
          })
          .filter(item => item.kind === 'text' ? item.text.length > 0 : item.file.length > 0)
          .slice(0, AUTO_STATUS_MAX_ITEMS);
      }
      if (Array.isArray(stored.posted)) {
        cfg.posted = stored.posted
          .filter(p => p && typeof p.name === 'string' && typeof p.id === 'string' && p.id && p.key && typeof p.key === 'object')
          .map(p => ({
            name: normalizePostedStatusName(p.name),
            id: String(p.id),
            key: {
              remoteJid: typeof p.key.remoteJid === 'string' ? p.key.remoteJid : 'status@broadcast',
              id: String(p.key.id || p.id),
              fromMe: p.key.fromMe !== false,
              ...(typeof p.key.participant === 'string' && p.key.participant ? { participant: p.key.participant } : {})
            },
            postedAt: Number(p.postedAt) || 0,
            kind: p.kind === 'text' ? 'text' : 'image',
            itemId: typeof p.itemId === 'string' ? p.itemId : '',
            index: Number.isInteger(p.index) ? p.index : 0
          }))
          .filter(p => p.name.length > 0)
          .slice(0, AUTO_STATUS_MAX_POSTED);
      }
      if (cfg.enabled && !cfg.nextAt) cfg.nextAt = Date.now();
      if (cfg.enabled) {
        const overdueMs = cfg.nextAt && Date.now() > cfg.nextAt ? Date.now() - cfg.nextAt : 0;
        console.log(`[AUS] restore enabled=true items=${cfg.items.length} nextAt=${cfg.nextAt || 0} overdueMs=${overdueMs}`);
      }
    }
    if (data.welcomeSettings && typeof data.welcomeSettings === 'object') {
      for (const [jid, value] of Object.entries(data.welcomeSettings)) {
        state.welcomeSettings.set(jid, {
          enabled: value?.enabled !== false,
          message: normalizeStoredGreeting('welcome', value?.message)
        });
      }
    }
    if (data.farewellSettings && typeof data.farewellSettings === 'object') {
      for (const [jid, value] of Object.entries(data.farewellSettings)) {
        state.farewellSettings.set(jid, {
          enabled: value?.enabled !== false,
          message: normalizeStoredGreeting('farewell', value?.message)
        });
      }
    }
    if (data.warnings && typeof data.warnings === 'object') {
      for (const [k, v] of Object.entries(data.warnings)) state.warnings.set(k, v);
    }
    if (contactStore && (Array.isArray(data.knownContacts) || data.lidToPhone)) {
      await saveSessionData(state);
      console.log(`[CONTACTS] migrated json contacts/lids to sqlite phone=${state.phoneNumber}`);
    }
    console.log(`[DATA] ${state.phoneNumber} loaded ${state.monitoredNumbers.size} monitored, ${state.knownContacts.size} contacts, ${state.aiTargets.size} AI targets, ${state.aiGroups.size} AI groups`);
  } catch (err) {
    console.error(`[DATA] load failed for ${state.phoneNumber}:`, err.message);
  }
}

async function saveSessionData(state) {
  try {
    const aus = ensureAutoUpdateStatus(state);
    const data = {
      monitoredNumbers: [...state.monitoredNumbers],
      knownContacts: state.contactStore ? undefined : [...state.knownContacts],
      contactRefresh: { ...ensureContactRefresh(state) },
      lidToPhone: state.contactStore ? undefined : Object.fromEntries(state.lidToPhone),
      aiTargets: [...state.aiTargets],
      aiGroups: [...state.aiGroups],
      groqApiKey: state.groqApiKey,
      aiSystemPrompt: state.aiSystemPrompt,
      antilinkEnabled: [...state.antilinkEnabled.keys()],
      antilinkWarnings: Object.fromEntries(state.antilinkWarnings),
      antistatusEnabled: [...state.antistatusEnabled.keys()],
      antistatusCounts: Object.fromEntries(state.antistatusCounts),
      antispamEnabled: [...state.antispamEnabled.keys()],
      autoStatusView: !!state.autoStatusView,
      autoStatusLike: !!state.autoStatusLike,
      autoUpdateStatus: {
        enabled: !!aus.enabled,
        intervalMs: aus.intervalMs,
        nextAt: aus.nextAt,
        index: aus.index,
        lastAt: aus.lastAt,
        lastError: aus.lastError,
        audience: aus.audience,
        items: aus.items.map(item => item.kind === 'image'
          ? { id: item.id, kind: 'image', file: item.file, mime: item.mime, caption: item.caption, addedAt: item.addedAt }
          : { id: item.id, kind: 'text', text: item.text, addedAt: item.addedAt }),
        posted: aus.posted.map(p => ({
          name: p.name,
          id: p.id,
          key: {
            remoteJid: p.key?.remoteJid || 'status@broadcast',
            id: p.key?.id || p.id,
            fromMe: p.key?.fromMe !== false,
            ...(p.key?.participant ? { participant: p.key.participant } : {})
          },
          postedAt: p.postedAt,
          kind: p.kind,
          itemId: p.itemId,
          index: p.index
        }))
      },
      welcomeSettings: Object.fromEntries(state.welcomeSettings),
      farewellSettings: Object.fromEntries(state.farewellSettings),
      warnings: Object.fromEntries(state.warnings),
    };
    const _saveT0 = Date.now();
    await storage.saveBotState(state.phoneNumber, data);
    const _saveMs = Date.now() - _saveT0;
    if (_saveMs > 300) console.log(`[DATA] slow save for ${state.phoneNumber}: ${_saveMs}ms`);
  } catch (err) {
    console.error(`[DATA] save failed for ${state.phoneNumber}:`, err.message);
  }
}

async function sendImageViaFile(conn, jid, buffer, caption) {
  const tmpFile = path.join(os.tmpdir(), `wa_mon_${Date.now()}.jpeg`);
  await fsPromises.writeFile(tmpFile, buffer);
  try {
    await conn.sendMessage(jid, { image: { url: tmpFile }, caption });
  } finally {
    try { await fsPromises.unlink(tmpFile); } catch {}
  }
}

const getGroupMeta = async (conn, groupId) => {
  const cached = groupMetaCache.get(groupId);
  if (cached && Date.now() - cached.ts < GROUP_CACHE_TTL) return cached.metadata;
  const metadata = await conn.groupMetadata(groupId);
  groupMetaCache.set(groupId, { metadata, ts: Date.now() });
  return metadata;
};

const resolveGroupCmd = async (conn, from, args, _s) => {
  const sub = args[0]?.toLowerCase();
  let target = from;
  let replyTo = from;
  let remote = false;
  let meta = null;
  const last = args[args.length - 1];
  const hasJid = typeof last === 'string' && (last.endsWith('@g.us') || last.endsWith('@lid'));
  if (!from.endsWith('@g.us')) {
    if (!isOwnerChat(from, conn, _s)) throw new Error('❌ Owner only. Send this in the group, or run it from your DM with a group JID.');
    if (!hasJid) throw new Error('❌ Missing group JID. Usage: <cmd> <on|off> <group-jid>');
    target = args.pop();
    replyTo = from;
    remote = true;
    try {
      meta = await getGroupMeta(conn, target);
    } catch {
      throw new Error('❌ I am not in that group.');
    }
  } else if (hasJid) {
    args.pop();
  }
  return { sub, target, replyTo, remote, meta };
};

const hasLink = (text) => {
  if (!text) return false;
  const lower = text.toLowerCase();
  if (!lower.includes('http') && !lower.includes('www.') && !lower.includes('chat.whatsapp')) return false;
  const matches = text.match(/https?:\/\/[^\s]+|www\.[^\s]+|chat\.whatsapp\.com\/[^\s]+/gi);
  if (!matches) return false;
  for (const url of matches) {
    try {
      const hostname = new URL(url.startsWith('http') ? url : `https://${url}`).hostname;
      const domain = hostname.replace(/^www\./, '');
      if (!linkWhitelist.has(domain)) return true;
    } catch { return true; }
  }
  return false;
};

const isSpamming = (userId, _s) => {
  const now = Date.now();
  if (!_s.spamTracker.has(userId)) _s.spamTracker.set(userId, []);
  const timestamps = _s.spamTracker.get(userId);
  while (timestamps.length && now - timestamps[0] > SPAM_WINDOW_MS) timestamps.shift();
  timestamps.push(now);
  return timestamps.length > SPAM_MAX_MSGS;
};

async function deleteAuthFolder(phoneNumber) {
  try {
    await storage.deleteAuthSession(phoneNumber);
    connectedNumbers.delete(phoneNumber);
    console.log(`[AUTH] deleted session for ${phoneNumber}`);
  } catch (err) {
    console.error(`[AUTH] delete session failed for ${phoneNumber}:`, err.message);
  }
}

const RECONNECT_MAX_ATTEMPTS = 5;
const RECONNECT_BASE_DELAY = 10;
const RECONNECT_MAX_DELAY = 300;
const RECONNECT_COOLDOWN_AFTER = 60000;

const lastConnectedAt = new Map();
const healthRecoveryAt = new Map();

const HEALTH_SAMPLE_MS = 30000;
const HEALTH_LOG_INTERVAL_MS = 5 * 60 * 1000;
const HEALTH_FRAME_MAX_AGE_MS = 10 * 60 * 1000;
const HEALTH_STALL_MS = 20000;
const HEALTH_RECOVERY_WINDOW_MS = 15 * 60 * 1000;
const HEALTH_SOCKET_SILENCE_MS = 3 * 60 * 1000;

function healthAge(ts, now = Date.now()) {
  return ts ? now - ts : null;
}

function healthSummary(conn, now = Date.now()) {
  const h = conn?.health;
  if (!h) return null;
  const closedDelta = Math.max(0, signalHealth.closedSessionCount - (h.closedSessionBaseline || 0));
  return {
    state: h.needsRepair ? 'repair' : h.staleSince ? 'stale' : 'active',
    staleReason: h.staleReason || '',
    staleSince: h.staleSince || 0,
    needsRepair: !!h.needsRepair,
    connectedAt: h.connectedAt || 0,
    lastFrameAt: h.lastFrameAt || 0,
    lastMessageFrameAt: h.lastMessageFrameAt || 0,
    lastNotifyAt: h.lastNotifyAt || 0,
    lastCommandAt: h.lastCommandAt || 0,
    connectedAgeMs: healthAge(h.connectedAt, now),
    lastFrameAgeMs: healthAge(h.lastFrameAt, now),
    lastMessageFrameAgeMs: healthAge(h.lastMessageFrameAt, now),
    lastNotifyAgeMs: healthAge(h.lastNotifyAt, now),
    lastCommandAgeMs: healthAge(h.lastCommandAt, now),
    pendingFrames: h.pendingFrames?.size || 0,
    closedSessionCount: closedDelta,
    recovering: !!h.recovering,
  };
}

function scheduleReconnect(phoneNumber, socket, accountType = 'normal', transient = false) {
  if (reconnectTimers.has(phoneNumber)) {
    clearTimeout(reconnectTimers.get(phoneNumber));
    reconnectTimers.delete(phoneNumber);
  }
  const attempt = (reconnectAttempts.get(phoneNumber) || 0) + 1;
  reconnectAttempts.set(phoneNumber, attempt);

  if (attempt > RECONNECT_MAX_ATTEMPTS) {
    if (transient) {
      // 408/503 are temporary network issues — keep retrying, never purge the session
      reconnectAttempts.set(phoneNumber, Math.max(RECONNECT_MAX_ATTEMPTS - 2, 1));
      console.log(`[RECON] ${phoneNumber} hi transient error, retrying without purging`);
    } else {
      console.log(`[RECON] ${phoneNumber} max attempts (${RECONNECT_MAX_ATTEMPTS}) reached, purging stale session`);
      deleteAuthFolder(phoneNumber).catch(() => {});
      closeContactStore(sessions.get(phoneNumber), 'purge');
      sessions.delete(phoneNumber);
      reconnectAttempts.delete(phoneNumber);
      consecutive428.delete(phoneNumber);
      return;
    }
  }

  const lastOk = lastConnectedAt.get(phoneNumber) || 0;
  const sinceLastOk = Date.now() - lastOk;
  const delay = lastOk && sinceLastOk < RECONNECT_COOLDOWN_AFTER
    ? Math.min(RECONNECT_BASE_DELAY * Math.pow(2, attempt - 1), RECONNECT_MAX_DELAY)
    : RECONNECT_BASE_DELAY;

  const jitter = Math.random() * 0.3 * delay;
  const finalDelay = Math.round(delay + jitter);
  console.log(`[RECON] ${phoneNumber} in ${finalDelay}s (attempt ${attempt})`);
  const timer = setTimeout(async () => {
    if (!isConnecting.get(phoneNumber)) {
      try {
        await startBot(phoneNumber, socket, undefined, undefined, undefined, accountType);
      } catch (err) {
        console.error(`[RECON] failed for ${phoneNumber}:`, err.message);
        isConnecting.delete(phoneNumber);
        if (socket) socket.emit('reconnect-failed', err.message);
      }
    }
    reconnectTimers.delete(phoneNumber);
  }, finalDelay * 1000);
  reconnectTimers.set(phoneNumber, timer);
}

function healthNotifyTarget(conn, ownerNumber) {
  try {
    if (conn.user?.id) return jidNormalizedUser(conn.user.id);
  } catch (_) {}
  return ownerNumber + '@s.whatsapp.net';
}

async function notifyHealthIssue(conn, ownerNumber, reason, force = false) {
  const h = conn?.health;
  if (!h || !conn.user) return false;
  const now = Date.now();
  if (!force && now - (h.lastHealthNotifyAt || 0) < 10 * 60 * 1000) return false;
  h.lastHealthNotifyAt = now;
  const target = healthNotifyTarget(conn, ownerNumber);
  const text = [
    '*CYPHER MD - connection warning*',
    '',
    'I can send this message, but I am not receiving your messages reliably.',
    'This usually means the WhatsApp linked-device session has gone stale.',
    '',
    '*How to fix it:*',
    '1. Open the CYPHER MD dashboard.',
    '2. Tap *RE-LINK* next to this number.',
    '3. In WhatsApp, open *Linked Devices* and enter the new pairing code.',
    '',
    'Your bot settings are kept.',
    'After linking, send *.ping* to test.',
    '',
    'Reason: ' + reason,
  ].join('\n');
  try {
    const sent = await conn.sendMessage(target, { text });
    const id = sent?.key?.id;
    if (id) {
      h.healthNotifyIds.add(id);
      if (h.healthNotifyIds.size > 20) {
        h.healthNotifyIds.delete(h.healthNotifyIds.values().next().value);
      }
    }
    console.log(`[HEALTH] notify.sent phone=${ownerNumber} targetDomain=${String(target).split('@')[1] || 'unknown'} reason=${reason} id=${id || 'none'}`);
    return true;
  } catch (err) {
    console.error(`[HEALTH] notify.failed phone=${ownerNumber} targetDomain=${String(target).split('@')[1] || 'unknown'} reason=${reason} error=${err.message}`);
    return false;
  }
}

function finishHealthProbe(conn, source) {
  const h = conn?.health;
  if (!h?.probe) return false;
  const waited = Date.now() - h.probe.startedAt;
  clearTimeout(h.probe.timer);
  h.probe = null;
  console.log(`[HEALTH] probe.ok phone=${conn.state?.phoneNumber || 'unknown'} source=${source} waited=${waited}ms`);
  return true;
}

async function runHealthProbe(conn, ownerNumber, timeoutMs = 30000) {
  const h = conn?.health;
  if (!h || !conn.user) return { ok: false, message: 'No active WhatsApp session.' };
  if (h.probe) {
    clearTimeout(h.probe.timer);
    h.probe = null;
  }
  const target = healthNotifyTarget(conn, ownerNumber);
  const probe = { startedAt: Date.now(), id: `probe-${Date.now()}`, timer: null };
  const text = [
    '*CYPHER MD - health test*',
    '',
    'I can send this message. Please reply with *.ping* within 30 seconds.',
    'If I receive no reply, I will assume this session is stale and tell you how to re-link.',
  ].join('\n');
  try {
    const sent = await conn.sendMessage(target, { text });
    const id = sent?.key?.id;
    if (id) {
      h.healthNotifyIds.add(id);
      if (h.healthNotifyIds.size > 20) {
        h.healthNotifyIds.delete(h.healthNotifyIds.values().next().value);
      }
    }
    h.probe = probe;
    probe.timer = setTimeout(async () => {
      if (!h.probe || h.probe.id !== probe.id) return;
      h.probe = null;
      console.error(`[HEALTH] probe.timeout phone=${ownerNumber} wait=${timeoutMs}ms targetDomain=${String(target).split('@')[1] || 'unknown'}`);
      h.needsRepair = true;
      h.staleReason = 'health-probe-timeout';
      await notifyHealthIssue(conn, ownerNumber, 'I sent a health test and received no reply within 30 seconds', true);
    }, timeoutMs);
    console.log(`[HEALTH] probe.sent phone=${ownerNumber} targetDomain=${String(target).split('@')[1] || 'unknown'} timeoutMs=${timeoutMs} id=${id || 'none'}`);
    return { ok: true, message: 'Test sent. Reply .ping in WhatsApp within 30 seconds.' };
  } catch (err) {
    console.error(`[HEALTH] probe.failed phone=${ownerNumber} targetDomain=${String(target).split('@')[1] || 'unknown'} error=${err.message}`);
    return { ok: false, message: 'Could not send test: ' + err.message };
  }
}

async function recoverStaleSession(conn, phoneNumber, socket, accountType, reason) {
  const h = conn?.health;
  if (!h || h.recovering || h.needsRepair) return;
  const now = Date.now();
  const lastRecovery = healthRecoveryAt.get(phoneNumber) || 0;
  if (lastRecovery && now - lastRecovery < HEALTH_RECOVERY_WINDOW_MS) {
    h.needsRepair = true;
    h.staleReason = 'persistent-after-reconnect:' + reason;
    console.error(`[HEALTH] needs-repair phone=${phoneNumber} reason=${h.staleReason} lastRecoveryAge=${now - lastRecovery}ms`);
    await notifyHealthIssue(conn, phoneNumber, 'the connection is still stale after an automatic restart', true);
    return;
  }
  healthRecoveryAt.set(phoneNumber, now);
  h.recovering = true;
  console.error(`[HEALTH] reconnect.attempt phone=${phoneNumber} reason=${reason} pending=${h.pendingFrames?.size || 0}`);
  await notifyHealthIssue(conn, phoneNumber, 'I detected a stalled message pipeline and am restarting the connection', true);
  connections.delete(phoneNumber);
  isConnecting.delete(phoneNumber);
  await cleanupSocket(conn);
  setTimeout(() => {
    startBot(phoneNumber, socket, undefined, undefined, undefined, accountType).catch((err) => {
      console.error(`[HEALTH] reconnect.failed phone=${phoneNumber} error=${err.message}`);
    });
  }, 2000);
}

async function cleanupSocket(conn) {
  if (!conn) return;
  if (conn._healthTimer) {
    clearInterval(conn._healthTimer);
    conn._healthTimer = null;
  }
  if (conn.health?.probe?.timer) {
    clearTimeout(conn.health.probe.timer);
    conn.health.probe = null;
  }
  if (conn._autoUpdateStatusTimer) {
    clearInterval(conn._autoUpdateStatusTimer);
    conn._autoUpdateStatusTimer = null;
  }
  if (conn._autoUpdateStatusStart) {
    clearTimeout(conn._autoUpdateStatusStart);
    conn._autoUpdateStatusStart = null;
  }
  if (conn._syncStatsTimer) {
    clearInterval(conn._syncStatsTimer);
    conn._syncStatsTimer = null;
  }
  if (conn._contactRefreshTimer) {
    clearTimeout(conn._contactRefreshTimer);
    conn._contactRefreshTimer = null;
  }
  if (conn._contactRefreshRetryTimer) {
    clearTimeout(conn._contactRefreshRetryTimer);
    conn._contactRefreshRetryTimer = null;
  }
  if (conn._infoJoinTimer) {
    clearTimeout(conn._infoJoinTimer);
    conn._infoJoinTimer = null;
  }
  if (conn._welcomeTimeout) {
    clearTimeout(conn._welcomeTimeout);
    conn._welcomeTimeout = null;
  }
  try {
    conn.ev.removeAllListeners();
    if (conn.ws) await conn.ws.close();
    if (typeof conn.end === 'function') await conn.end();
  } catch (err) {
    console.error('[SOCK] cleanup error:', err.message);
  }
}

const GREETING_DEFAULTS = {
  welcome: '{BOT OWNER} uses CYPHER MD to welcome {NEW USER} to this Group Chat. Keep your bag of shit outside and have fun. We are one big family here, so we hope you are here to stay and have fun with us.',
  farewell: 'And Another One Bites the Dust\n{BOT OWNER} uses CYPHER MD to acknowledge the removal or exit from the group chat of {LEFT MEMBER}. If they left in peace, we hope they find happiness. If they were removed, good riddance — don\'t spoil the fun for the others.'
};
const LEGACY_GREETING_DEFAULTS = {
  welcome: '{BOT OWNER} uses CYPHER MD to welcome {NEW USER} to this Group Chat keep your bag of shit outside and have FUn we are one Big Family here so we hope youre here to stay and have Fun for us',
  farewell: 'And Another One BItes The Dust\n{BOT OWNER} uses CYPHER MD to acknowledge the removal or Exit from the GC of {LEFT MEMBER} if he left i peace we hope he finds fun if he was removed good ridance before you spoil the fun for the others'
};
const GREETING_VARIABLES = '{BOT OWNER}, {NEW USER}, {LEFT MEMBER}, {mention}, {user}, {number}, {group}, {count}';
const recentGreetings = new Map();

const greetingSettingsMap = (_s, kind) => {
  if (!_s) return null;
  if (!_s.welcomeSettings) _s.welcomeSettings = new Map();
  if (!_s.farewellSettings) _s.farewellSettings = new Map();
  return kind === 'welcome' ? _s.welcomeSettings : _s.farewellSettings;
};

const normalizeStoredGreeting = (kind, message) => {
  const text = typeof message === 'string' ? message : '';
  return text === LEGACY_GREETING_DEFAULTS[kind] ? GREETING_DEFAULTS[kind] : text;
};

const getGreetingSettings = (_s, groupJid, kind) => {
  const map = greetingSettingsMap(_s, kind);
  const stored = map?.get(groupJid);
  return {
    enabled: stored?.enabled === true,
    message: typeof stored?.message === 'string' ? normalizeStoredGreeting(kind, stored.message) : GREETING_DEFAULTS[kind]
  };
};

const getGreetingOwnerName = (conn, _s) => {
  return conn?.user?.name
    || conn?.authState?.creds?.me?.name
    || conn?.pushName
    || (_s?.ownerNumber ? `@${_s.ownerNumber}` : 'The bot owner');
};

const renderGreetingTemplate = (template, vars) => {
  return String(template || '')
    .replace(/\{\s*(bot owner|owner|new user|left member|mention|user|number|group|count)\s*\}/gi, (_, key) => {
      const normalized = key.trim().toLowerCase();
      const value = vars[normalized] === undefined ? vars[key] : vars[normalized];
      return value === undefined || value === null ? '' : String(value);
    })
    .replace(/\\n/g, '\n');
};

async function handleGreetingCommand(kind, conn, from, args, msg, sender, groupMeta, isAdmin) {
  const _s = conn.state;
  const { sub, target, replyTo, remote, meta } = await resolveGroupCmd(conn, from, args, _s);
  if (!remote && !isAdmin) throw new Error('❌ Not admin.');
  const map = greetingSettingsMap(_s, kind);
  const settings = getGreetingSettings(_s, target, kind);
  const label = kind === 'welcome' ? 'Welcome' : 'Farewell';
  const icon = kind === 'welcome' ? '👋' : '🚪';
  const subText = String(sub || '');
  const bareTarget = !!subText && subText.toLowerCase() === String(target).toLowerCase();
  const action = bareTarget ? 'on' : (subText.toLowerCase() || 'status');

  if (action === 'on' || action === 'off') {
    const enabled = action === 'on';
    map.set(target, { enabled, message: settings.message });
    await saveSessionData(_s);
    await conn.sendMessage(replyTo, { text: `${icon} Auto-${label.toLowerCase()} ${enabled ? 'ON' : 'OFF'} for ${meta?.subject || 'this group'}.` });
    return;
  }

  if (action === 'set') {
    const text = args.slice(1).join(' ').trim();
    if (!text) throw new Error(`❌ Usage: .${kind} set <message>\nVariables: ${GREETING_VARIABLES}. Use \\n for a new line.`);
    if (text.length > 1000) throw new Error('❌ Message is too long (max 1000 characters).');
    map.set(target, { enabled: true, message: text });
    await saveSessionData(_s);
    await conn.sendMessage(replyTo, { text: `${icon} ${label} message saved:\n\n${text}` });
    return;
  }

  if (action === 'reset') {
    map.delete(target);
    await saveSessionData(_s);
    await conn.sendMessage(replyTo, { text: `${icon} ${label} message reset to default.` });
    return;
  }

  const previewGroup = meta?.subject || groupMeta?.subject || 'this group';
  const stateText = settings.enabled ? 'ON' : 'OFF';
  await conn.sendMessage(replyTo, {
    text: `${icon} *Auto-${label.toLowerCase()}* for ${previewGroup}: ${stateText}\n\n*Current message:*\n${settings.message}\n\nVariables: ${GREETING_VARIABLES}.`
  });
}

// ------------------------------------------------------------------
// Command Registry (minimal, fast)
// ------------------------------------------------------------------
const commands = {
  ping: {
    handler: async (conn, from, args, msg, sender) => {
      console.log(`[PING] from="${from}" sender="${sender}"`);
      await conn.sendMessage(from, { text: '🏓 Pong! CYPHER MD is still active!' });
    },
    aliases: ['p'],
    args: [],
    groupAdminRequired: false,
  },
  testimg: {
    handler: async (conn, from) => {
      console.log('[TEST] sending test image');
      try {
        const testBuffer = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
        await conn.sendMessage(from, { image: testBuffer, caption: '🧪 Test image' });
      } catch (err) {
        console.error('[TEST] error:', err.message);
      }
    },
    aliases: [],
    args: [],
    groupAdminRequired: false,
  },
  time: {
    handler: async (conn, from) => {
      await conn.sendMessage(from, { text: `🕐 ${new Date().toLocaleString()}` });
    },
    aliases: [],
    args: [],
    groupAdminRequired: false,
  },
  reverse: {
    handler: async (conn, from, args) => {
      const text = args.join(' ');
      if (!text) throw new Error('❌ Provide text to reverse.');
      await conn.sendMessage(from, { text: `🔄 ${text.split('').reverse().join('')}` });
    },
    aliases: ['r'],
    args: ['text'],
    groupAdminRequired: false,
  },
  quote: {
    handler: async (conn, from) => {
      const quotes = [
        "The only way to do great work is to love what you do. — Steve Jobs",
        "In the middle of every difficulty lies opportunity. — Albert Einstein",
        "It does not matter how slowly you go as long as you do not stop. — Confucius",
        "Success is not final, failure is not fatal. — Winston Churchill",
        "Believe you can and you're halfway there. — Theodore Roosevelt",
        "Code is like humor. When you have to explain it, it's bad. — Cory House",
        "SEE IT, TOUCH IT, OBTAIN IT. — CYPHER MD 👑"
      ];
      const random = quotes[Math.floor(Math.random() * quotes.length)];
      await conn.sendMessage(from, { text: `💬 ${random}` });
    },
    aliases: [],
    args: [],
    groupAdminRequired: false,
  },
  bio: {
    handler: async (conn, from, args, msg, sender) => {
      const status = await conn.fetchStatus(sender);
      await conn.sendMessage(from, { text: `📝 ${status?.status || 'No bio set'}` });
    },
    aliases: [],
    args: [],
    groupAdminRequired: false,
  },
  getpp: {
    handler: async (conn, from, args, msg, sender) => {
      const ctx = msg.message?.extendedTextMessage?.contextInfo;
      let target = ctx?.participant || sender;
      if (ctx?.stanzaId && ctx?.participant && ctx.participant.endsWith('@lid')) {
        try {
          const resolved = await resolveJid(ctx.participant, conn);
          if (resolved !== ctx.participant) target = resolved;
        } catch (_) {}
      }
      if (!ctx && args[0]) target = args[0].replace(/[^0-9]/g, '') + '@s.whatsapp.net';
      try {
        const ppUrl = await conn.profilePictureUrl(target, 'image');
        await conn.sendMessage(from, { image: { url: ppUrl }, caption: '🖼️ Profile picture' });
      } catch {
        await conn.sendMessage(from, { text: '❌ No profile picture found.' });
      }
    },
    aliases: [],
    args: ['optional'],
    groupAdminRequired: false,
  },
  inspect: {
    handler: async (conn, from, args, msg) => {
      const ctx = getCommandContextInfo(msg.message);
      const quoted = ctx?.quotedMessage || msg.message;
      const inner = quoted?.audioStickerMessage?.message
        || quoted?.viewOnceMessage?.message
        || quoted?.viewOnceMessageV2?.message
        || quoted;
      const stickerMsg = inner?.stickerMessage || inner?.lottieStickerMessage?.message?.stickerMessage;
      const audioMsg = stickerMsg?.audioMessage;
      const lines = [];
      const bool = (v) => (v === undefined ? 'absent' : v ? 'true' : 'false');
      const len = (v) => {
        if (v === undefined || v === null) return 'absent';
        if (Buffer.isBuffer(v)) return v.length + 'b';
        if (typeof v === 'string') return v.length + 'chars';
        if (Array.isArray(v)) return v.length + 'items';
        return typeof v;
      };
      lines.push('*inspect*');
      lines.push('top keys: ' + (Object.keys(quoted || {}).join(',') || '(none)'));
      if (quoted?.audioStickerMessage) {
        lines.push('audioSticker(134): present');
        lines.push('  inner keys: ' + (Object.keys(quoted.audioStickerMessage.message || {}).join(',') || '(none)'));
      } else {
        lines.push('audioSticker(134): absent');
      }
      if (stickerMsg) {
        lines.push('stickerMessage(26) keys: ' + Object.keys(stickerMsg).join(','));
        lines.push('  mimetype=' + stickerMsg.mimetype + ' fileLength=' + stickerMsg.fileLength + ' isAnimated=' + bool(stickerMsg.isAnimated) + ' premium=' + stickerMsg.premium + ' emojis=' + JSON.stringify(stickerMsg.emojis));
        lines.push('  fileSha256=' + len(stickerMsg.fileSha256) + ' mediaKey=' + len(stickerMsg.mediaKey) + ' fileEncSha256=' + len(stickerMsg.fileEncSha256) + ' directPath=' + bool(stickerMsg.directPath) + ' url=' + bool(stickerMsg.url));
        lines.push('  contextInfo=' + (stickerMsg.contextInfo ? 'present keys=' + Object.keys(stickerMsg.contextInfo).join(',') : 'absent'));
      } else {
        lines.push('stickerMessage: absent');
      }
      if (audioMsg) {
        lines.push('audioMessage(26): present');
        lines.push('  mimetype=' + audioMsg.mimetype + ' fileLength=' + audioMsg.fileLength + ' seconds=' + audioMsg.seconds + ' ptt=' + bool(audioMsg.ptt));
        lines.push('  fileSha256=' + len(audioMsg.fileSha256) + ' mediaKey=' + len(audioMsg.mediaKey) + ' fileEncSha256=' + len(audioMsg.fileEncSha256) + ' directPath=' + bool(audioMsg.directPath) + ' url=' + bool(audioMsg.url));
        lines.push('  waveform=' + len(audioMsg.waveform) + ' streamingSidecar=' + len(audioMsg.streamingSidecar) + ' mediaKeyTimestamp=' + audioMsg.mediaKeyTimestamp);
        lines.push('  contextInfo=' + (audioMsg.contextInfo ? 'present keys=' + Object.keys(audioMsg.contextInfo).join(',') : 'absent'));
      } else {
        lines.push('audioMessage(26): absent');
      }
      if (stickerMsg) {
        try {
          const rel = { key: { remoteJid: from, id: ctx?.stanzaId, participant: ctx?.participant, fromMe: false }, message: inner };
          const buf = await downloadMediaMessage(rel, 'buffer', { logger: conn.logger });
          lines.push('webp bytes: ' + buf.length);
          try {
            const fs = require('fs');
            const dir = (process.env.CYPHER_DATA_DIR || 'files/data').replace(/[\\/]+$/, '');
            fs.writeFileSync(dir + '/inspect_last.webp', buf);
            lines.push('webp saved: ' + dir + '/inspect_last.webp');
          } catch (e) { lines.push('webp save failed: ' + (e?.message || e)); }
          const chunks = [];
          let exif = null;
          try {
            if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
              let off = 12;
              while (off + 8 <= buf.length && chunks.length < 60) {
                const fourcc = buf.toString('ascii', off, off + 4);
                const size = buf.readUInt32LE(off + 4);
                chunks.push(fourcc + ':' + size);
                if (fourcc === 'EXIF') {
                  const d = buf.subarray(off + 8, off + 8 + size);
                  const u = d.indexOf('UNICODE\0');
                  const b = d.indexOf(0x7b);
                  const s = u >= 0 ? u + 8 : (b >= 0 ? b : 0);
                  const js = d.toString('utf8', s).replace(/\0+$/, '');
                  try { exif = JSON.parse(js); } catch { exif = { _unparsed: true }; }
                }
                off += 8 + size + (size & 1);
              }
            }
          } catch (_) {}
          lines.push('webp chunks: ' + (chunks.join(',') || '(none)'));
          lines.push('audio sigs: ' + JSON.stringify({
            OggS: buf.indexOf('OggS'), OpusHead: buf.indexOf('OpusHead'),
            ID3: buf.indexOf('ID3'), fLaC: buf.indexOf('fLaC'), MP3: buf.indexOf(0xfffb)
          }));
          if (exif) {
            lines.push('webp EXIF: ' + JSON.stringify({
              hasSoundSha: Object.prototype.hasOwnProperty.call(exif, 'sound-sha256'),
              emojis: exif.emojis,
              name: exif['sticker-pack-name'],
              id: exif['sticker-pack-id'],
              keys: Object.keys(exif)
            }));
          } else {
            lines.push('webp EXIF: none/unreadable');
          }
        } catch (e) {
          lines.push('webp EXIF: download failed ' + (e?.message || e));
        }
      }
      console.log('[INSPECT] ' + lines.join(' | '));
      await conn.sendMessage(from, { text: lines.join('\n') });
    },
    aliases: ['ins'],
    args: [],
    groupAdminRequired: false,
  },
  sticker: {
    handler: async (conn, from, args, msg) => {
      const ctx = getCommandContextInfo(msg.message);
      const quoted = ctx?.quotedMessage;
      const imageMsg = quoted?.imageMessage || msg.message?.imageMessage;
      const videoMsg = quoted?.videoMessage || msg.message?.videoMessage;

      if (videoMsg) {
        if (!sticker.isAvailable()) {
          throw new Error('❌ Animated video stickers only work in the Android app.');
        }
        const targetMsg = quoted?.videoMessage
          ? {
              key: { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant, fromMe: false },
              message: { videoMessage: quoted.videoMessage }
            }
          : msg;
        const buffer = await downloadMediaMessage(targetMsg, 'buffer', { logger: conn.logger });
        const { webp, audio } = await sticker.videoBufferToSticker(buffer);
        const wantSound = process.env.STICKER_SOUND !== '0';
        if (wantSound && audio?.buffer?.length) {
          console.log(
            `[STICKER] sending sound sticker webp=${webp.length} audio=${audio.buffer.length} seconds=${audio.seconds}`
          );
          try {
            await conn.sendMessage(from, {
              soundSticker: {
                sticker: webp,
                audio: audio.buffer,
                seconds: audio.seconds,
                ptt: false
              }
            });
          } catch (err) {
            console.error(
              `[STICKER] sound sticker send failed: ${err?.message || err}; falling back to silent sticker`
            );
            if (err?.stack) console.error(err.stack);
            await conn.sendMessage(from, { sticker: webp });
          }
        } else {
          console.log(
            `[STICKER] sending animated sticker webp=${webp.length} bytes` +
              (audio?.buffer?.length ? ` (audio skipped; STICKER_SOUND=0 disables)` : '')
          );
          await conn.sendMessage(from, { sticker: webp });
        }
        return;
      }

      if (!imageMsg) throw new Error('❌ Reply to an image or a short video.');
      const targetMsg = quoted?.imageMessage
        ? {
            key: { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant, fromMe: false },
            message: { imageMessage: quoted.imageMessage }
          }
        : msg;
      const buffer = await downloadMediaMessage(targetMsg, 'buffer', { logger: conn.logger });
      const webp = await image.toWebp(buffer);
      await conn.sendMessage(from, { sticker: webp });
    },
    aliases: ['s'],
    args: [],
    groupAdminRequired: false,
  },
  toimage: {
    handler: async (conn, from, args, msg) => {
      const ctx = msg.message?.extendedTextMessage?.contextInfo;
      const quoted = ctx?.quotedMessage;
      const pickSticker = (node) => node?.stickerMessage
        || node?.audioStickerMessage?.message?.stickerMessage
        || node?.viewOnceMessage?.message?.stickerMessage
        || node?.viewOnceMessageV2?.message?.stickerMessage
        || null;
      const inner = pickSticker(quoted) || pickSticker(msg.message);
      if (!inner) throw new Error('❌ Reply to a sticker.');
      const targetMsg = pickSticker(quoted)
        ? {
            key: { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant, fromMe: false },
            message: { stickerMessage: inner }
          }
        : msg;
      const buffer = await downloadMediaMessage(targetMsg, 'buffer', { logger: conn.logger });
      const png = await image.toPng(buffer);
      await conn.sendMessage(from, { image: png, caption: '🖼️ I CYPHER MD has safely delivered your image!' });
    },
    aliases: ['ti'],
    args: [],
    groupAdminRequired: false,
  },
  fx: {
    handler: async (conn, from, args, msg) => {
      const effect = String(args[0] || '').toLowerCase();
      if (!effect || effect === 'list' || effect === 'help') {
        await conn.sendMessage(from, { text: audioFx.helpText() });
        return;
      }
      if (!audioFx.EFFECTS[audioFx.normalizeEffect(effect)]) {
        throw new Error(`❌ Unknown effect "${effect}". Use .fx list.`);
      }

      const ctx = getCommandContextInfo(msg.message);
      const quoted = ctx?.quotedMessage;
      let source = null;
      if (quoted?.audioMessage) {
        source = {
          key: { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant, fromMe: false },
          message: { audioMessage: quoted.audioMessage }
        };
      } else if (msg.message?.audioMessage) {
        source = msg;
      }
      if (!source) throw new Error('❌ Reply to a voice note or audio message.');

      const input = await downloadMediaMessage(source, 'buffer', {}, {
        logger: pino({ level: 'silent' }),
        reuploadRequest: conn.updateMediaMessage
      });
      if (!input?.length) throw new Error('❌ Download failed (empty media).');

      const output = String(args[1] || '').toLowerCase() === 'audio' ? 'audio' : 'voice';
      console.log(`[FX] start effect=${effect} output=${output} bytes=${input.length}`);
      try {
        const result = await audioFx.transformMedia(input, effect, { output });
        await conn.sendMessage(from, {
          audio: result.buffer,
          mimetype: result.mimetype,
          ptt: output === 'voice',
          seconds: Math.max(1, Math.round(result.seconds))
        }, { quoted: msg });
        console.log(`[FX] ok effect=${result.effect} source=${result.source} in=${input.length} out=${result.buffer.length} seconds=${result.seconds.toFixed(2)}`);
      } catch (err) {
        console.error(`[FX] failed effect=${effect} bytes=${input.length} error=${err.message}`);
        throw err;
      }
    },
    aliases: [],
    args: ['optional'],
    groupAdminRequired: false,
  },
  runtime: {
    handler: async (conn, from) => {
      const uptime = Date.now() - startTime;
      const seconds = Math.floor((uptime / 1000) % 60);
      const minutes = Math.floor((uptime / (1000 * 60)) % 60);
      const hours = Math.floor((uptime / (1000 * 60 * 60)) % 24);
      const days = Math.floor(uptime / (1000 * 60 * 60 * 24));
      await conn.sendMessage(from, { text: `⏱️ ${days}d ${hours}h ${minutes}m ${seconds}s` });
    },
    aliases: ['uptime'],
    args: [],
    groupAdminRequired: false,
  },
  stats: {
    handler: async (conn, from) => {
      const _s = conn.state;
      const mem = process.memoryUsage();
      await conn.sendMessage(from, {
        text: `📊 Commands: ${_s.totalCommandsAttempted}/${_s.totalCommandsSucceeded} | Groups: ${_s.currentGroups.size} | Uptime: ${Math.floor((Date.now() - startTime) / 1000)}s | Memory: ${(mem.heapUsed / 1024 / 1024).toFixed(2)} MB`
      });
    },
    aliases: [],
    args: [],
    groupAdminRequired: false,
  },
  kick: {
    handler: async (conn, from, args, msg, sender, groupMeta, isAdmin, botJid) => {
      if (!isAdmin) throw new Error('❌ Not admin.');
      const ctx = normalizeMessageContent(msg.message)?.extendedTextMessage?.contextInfo;
      let target = (ctx?.stanzaId && ctx?.participant) || null;
      if (!target && ctx?.mentionedJid?.length) target = ctx.mentionedJid[0];
      if (!target) {
        const num = args[0]?.replace(/[^0-9]/g, '');
        if (num) target = num + '@s.whatsapp.net';
      }
      if (!target) throw new Error('❌ Reply or mention.');
      if (target === botJid) throw new Error('❌ Cannot kick myself.');
      if (!groupMeta.participants.some(p => p.id === target)) throw new Error('❌ Not in group.');
      await conn.groupParticipantsUpdate(from, [target], 'remove');
      await conn.sendMessage(from, { text: `👢 Kicked @${target.split('@')[0]} OTILO!`, mentions: [target] });
    },
    aliases: [],
    args: ['@user'],
    groupAdminRequired: true,
  },
  removeunreact: {
    handler: async (conn, from, args, msg, sender, groupMeta, isAdmin, botJid) => {
      const lowerArgs = args.map(a => String(a).toLowerCase());
      const self = lowerArgs.includes('self');
      const ownerJid = ((conn.state?.ownerNumber) || normalizeJid(sender) || normalizeJid(conn.user?.id)) + '@s.whatsapp.net';
      let outputChat = self ? ownerJid : from;
      try {
      if (!from.endsWith('@g.us')) throw new Error('❌ Groups only.');
      if (!isAdmin) throw new Error('❌ Not admin.');
      const botAdmin = groupMeta.participants.some(p => {
        if (!p.admin) return false;
        return areJidsSameUser(p.id, botJid || conn.user?.id || '')
          || (conn.user?.lid && areJidsSameUser(p.id, conn.user.lid));
      });
      if (!botAdmin) throw new Error('❌ I must be admin.');
      const ctx = getCommandContextInfo(msg.message);
      if (!ctx?.stanzaId) throw new Error('❌ Reply to the message you want to check.');
      pruneReactionStore(conn.state);
      const aliasMap = buildReactionAliasMap(groupMeta);
      const storeKey = `${from}:${ctx.stanzaId}`;
      const snapshotKey = `${from}:${normalizeJid(sender) || sender}:${ctx.stanzaId}`;
      const stored = conn.state.reactionStore.get(storeKey);
      const confirm = lowerArgs.includes('confirm');
      const force = lowerArgs.some(a => a === 'force' || a === 'all');
      const selfFlag = self ? ' self' : '';
      const reactedMap = new Map();
      const reactedAliases = new Set();
      for (const entry of stored?.values() || []) {
        const rawIdentity = entry.canonical || entry.jid;
        const participant = await canonicalReactionParticipant(rawIdentity, conn, aliasMap);
        const display = participant || {
          id: rawIdentity,
          phoneNumber: rawIdentity?.endsWith('@s.whatsapp.net') ? rawIdentity : undefined,
          lid: rawIdentity?.endsWith('@lid') ? rawIdentity : undefined
        };
        const aliases = identityAliases(display);
        aliases.add(rawIdentity);
        aliases.add(entry.jid);
        if ([...aliases].some(alias => reactedAliases.has(alias))) continue;
        for (const alias of aliases) reactedAliases.add(alias);
        reactedMap.set(display.id || rawIdentity, { participant: display, aliases, text: entry.text || 'reaction', raw: entry.jid });
      }
      const protectedAliases = new Set();
      for (const raw of [sender, botJid, conn.user?.id, conn.user?.lid].filter(Boolean)) {
        const participant = await canonicalReactionParticipant(raw, conn, aliasMap);
        const aliases = identityAliases(participant || raw);
        aliases.add(raw);
        for (const alias of aliases) protectedAliases.add(alias);
      }
      const ownerNumber = conn.state?.ownerNumber;
      if (ownerNumber) protectedAliases.add(normalizeJid(ownerNumber));
      for (const p of groupMeta.participants) {
        if (normalizeJid(p.id) === normalizeJid(ownerNumber) || normalizeJid(p.phoneNumber) === normalizeJid(ownerNumber) || normalizeJid(p.lid) === normalizeJid(ownerNumber)) {
          for (const alias of identityAliases(p)) protectedAliases.add(alias);
        }
      }
      const mentionFor = (participant) => {
        const jid = bestReactionJid(participant);
        if (!jid) return participant.id;
        return jid.includes('@') ? jid : jid + '@s.whatsapp.net';
      };
      const sendChunked = async (header, lines, mentions) => {
        const scopedHeader = self ? `🏷️ Group: ${from}\n${header}` : header;
        if (lines.length <= 35) {
          await conn.sendMessage(outputChat, { text: `${scopedHeader}\n${lines.join('\n') || 'None'}`, mentions });
          return;
        }
        await conn.sendMessage(outputChat, { text: `${scopedHeader}\n${lines.slice(0, 35).join('\n')}`, mentions: mentions.slice(0, 35) });
        for (let i = 35; i < lines.length; i += 35) {
          await conn.sendMessage(outputChat, { text: lines.slice(i, i + 35).join('\n') });
        }
      };
      const reacted = [...reactedMap.values()];
      const humanReacted = reacted.filter(entry => !sharesAlias(entry.aliases, protectedAliases));
      const nonReactors = groupMeta.participants.filter(p => !sharesAlias(identityAliases(p), reactedAliases) && !sharesAlias(identityAliases(p), protectedAliases));
      const reactedLines = reacted.map((entry, index) => {
        const mention = mentionFor(entry.participant);
        const kind = entry.participant.id?.endsWith('@lid') ? 'LID' : 'JID';
        return `${index + 1}. @${normalizeJid(mention)} ${entry.text} (${kind})`;
      });
      const nonReactorLines = nonReactors.map((p, index) => `${index + 1}. @${normalizeJid(mentionFor(p))}`);
      if (!confirm) {
        if (!stored?.size && !force) {
          throw new Error(`❌ No tracked reactions for that message. Reactions are only counted after the bot sees them; use \`.removeunreact force${selfFlag}\` to preview removal of everyone except you and me.`);
        }
        if (!humanReacted.length && !force) {
          throw new Error(`❌ Only protected/self reactions were seen for that message; use \`.removeunreact force${selfFlag}\` to preview removal anyway.`);
        }
        removeUnreactPending.set(snapshotKey, {
          ts: Date.now(),
          group: from,
          messageId: ctx.stanzaId,
          nonReactorIds: nonReactors.map(p => p.id),
          reactedIds: reacted.map(entry => entry.participant.id),
          self
        });
        await sendChunked(`🧪 *Reacted* to that message (${reacted.length}/${groupMeta.participants.length}):`, reactedLines, reacted.map(entry => mentionFor(entry.participant)));
        await sendChunked(`🗑️ *Will be removed* (${nonReactors.length}/${groupMeta.participants.length}):`, nonReactorLines, nonReactors.map(p => mentionFor(p)));
        await conn.sendMessage(outputChat, { text: `Reply to the same message with \`.removeunreact force${selfFlag} confirm\` within 5 minutes to execute. Nothing was removed yet.` });
        console.log(`[UNREACT] preview group=${from} id=${ctx.stanzaId} reacted=${reacted.length} humanReacted=${humanReacted.length} targets=${nonReactors.length}`);
        return;
      }
      const snapshot = removeUnreactPending.get(snapshotKey);
      if (snapshot?.self) outputChat = ownerJid;
      if (!snapshot || snapshot.group !== from || snapshot.messageId !== ctx.stanzaId) {
        throw new Error(`❌ No preview found. Reply to the same message with \`.removeunreact${selfFlag}\` first.`);
      }
      if (Date.now() - snapshot.ts > REMOVEUNREACT_CONFIRM_TTL_MS) {
        removeUnreactPending.delete(snapshotKey);
        throw new Error(`❌ Preview expired. Reply to the same message with \`.removeunreact${selfFlag}\` again.`);
      }
      const targetIds = snapshot.nonReactorIds || [];
      const targets = groupMeta.participants.filter(p => targetIds.includes(p.id));
      if (targets.length !== targetIds.length) {
        removeUnreactPending.delete(snapshotKey);
        throw new Error(`❌ Group membership changed since the preview. Run \`.removeunreact${selfFlag}\` again.`);
      }
      await conn.sendMessage(outputChat, { text: `🗑️ Removing ${targets.length} previewed non-reactor(s)...` });
      const results = [];
      for (let i = 0; i < targets.length; i += 1) {
        const participant = targets[i];
        try {
          const res = await conn.groupParticipantsUpdate(from, [participant.id], 'remove');
          const status = Array.isArray(res) ? res[0]?.status : String(res || '');
          results.push({ participant, ok: !status || status === '200', status: status || '200' });
        } catch (err) {
          results.push({ participant, ok: false, status: err.message });
        }
        console.log(`[UNREACT] remove id=${ctx.stanzaId} target=${participant.id} status=${results[results.length - 1].status}`);
        if (i < targets.length - 1) await new Promise(resolve => setTimeout(resolve, 350));
      }
      const removed = results.filter(r => r.ok);
      const failed = results.filter(r => !r.ok);
      const removedLines = removed.map(r => `@${normalizeJid(mentionFor(r.participant))}`);
      const failedLines = failed.map(r => `@${normalizeJid(mentionFor(r.participant))} (${r.status})`);
      const summary = `✅ Removed ${removed.length}/${targets.length} previewed non-reactor(s).${removedLines.length ? `\n${removedLines.join('\n')}` : ''}${failedLines.length ? `\n\n❌ Failed:\n${failedLines.join('\n')}` : ''}`;
      await conn.sendMessage(outputChat, { text: summary, mentions: removed.map(r => mentionFor(r.participant)) });
      removeUnreactPending.delete(snapshotKey);
      conn.state.reactionStore.delete(storeKey);
      console.log(`[UNREACT] done group=${from} id=${ctx.stanzaId} reacted=${reacted.length} humanReacted=${humanReacted.length} targets=${targets.length} removed=${removed.length} failed=${failed.length}`);
      } catch (err) {
        if (!self) throw err;
        await conn.sendMessage(ownerJid, { text: err.message || '❌ Error.' });
        console.error(`[UNREACT] self error group=${from}: ${err.message}`);
      }
    },
    aliases: ['unreactremove'],
    args: ['confirm', 'force', 'self'],
    groupAdminRequired: true,
  },
  warn: {
    handler: async (conn, from, args, msg, sender, groupMeta, isAdmin, botJid) => {
      if (!isAdmin) throw new Error('❌ Not admin.');
      const _s = conn.state;
      const ctx = normalizeMessageContent(msg.message)?.extendedTextMessage?.contextInfo;
      let target = (ctx?.stanzaId && ctx?.participant) || null;
      if (!target && ctx?.mentionedJid?.length) target = ctx.mentionedJid[0];
      if (!target) {
        const num = args[0]?.replace(/[^0-9]/g, '');
        if (num) target = num + '@s.whatsapp.net';
      }
      if (!target) throw new Error('❌ Reply or mention.');
      if (target === botJid) throw new Error('❌ Cannot warn myself.');
      if (!groupMeta.participants.some(p => p.id === target)) throw new Error('❌ Not in group.');
      const key = `${from}:${target}`;
      const count = (_s.warnings.get(key) || 0) + 1;
      _s.warnings.set(key, count);
      await conn.sendMessage(from, { text: `⚔️ Warned @${target.split('@')[0]} (${count}/4)`, mentions: [target] });
      if (count >= 4) {
        await conn.groupParticipantsUpdate(from, [target], 'remove');
        await conn.sendMessage(from, { text: `🔨 Auto-kicked @${target.split('@')[0]} after 4 warnings OTILO!`, mentions: [target] });
        _s.warnings.delete(key);
      }
    },
    aliases: [],
    args: ['@user'],
    groupAdminRequired: true,
  },
  unwarn: {
    handler: async (conn, from, args, msg, sender, groupMeta, isAdmin, botJid) => {
      if (!isAdmin) throw new Error('❌ Not admin.');
      const _s = conn.state;
      const ctx = normalizeMessageContent(msg.message)?.extendedTextMessage?.contextInfo;
      let target = (ctx?.stanzaId && ctx?.participant) || null;
      if (!target && ctx?.mentionedJid?.length) target = ctx.mentionedJid[0];
      if (!target) {
        const num = args[0]?.replace(/[^0-9]/g, '');
        if (num) target = num + '@s.whatsapp.net';
      }
      if (!target) throw new Error('❌ Reply or mention.');
      const key = `${from}:${target}`;
      if (_s.warnings.has(key)) {
        _s.warnings.set(key, _s.warnings.get(key) - 1);
        if (_s.warnings.get(key) <= 0) _s.warnings.delete(key);
        await conn.sendMessage(from, { text: `🛡️ Removed a warning from @${target.split('@')[0]}`, mentions: [target] });
      } else {
        await conn.sendMessage(from, { text: `ℹ️ @${target.split('@')[0]} has no warnings.`, mentions: [target] });
      }
    },
    aliases: [],
    args: ['@user'],
    groupAdminRequired: true,
  },
  ban: {
    handler: async (conn, from, args, msg, sender, groupMeta, isAdmin, botJid) => {
      if (!isAdmin) throw new Error('❌ Not admin.');
      const ctx = normalizeMessageContent(msg.message)?.extendedTextMessage?.contextInfo;
      let target = (ctx?.stanzaId && ctx?.participant) || null;
      if (!target && ctx?.mentionedJid?.length) target = ctx.mentionedJid[0];
      if (!target) {
        const num = args[0]?.replace(/[^0-9]/g, '');
        if (num) target = num + '@s.whatsapp.net';
      }
      if (!target) throw new Error('❌ Reply or mention.');
      if (target === botJid) throw new Error('❌ Cannot ban myself.');
      if (!groupMeta.participants.some(p => p.id === target)) throw new Error('❌ Not in group.');
      await conn.groupParticipantsUpdate(from, [target], 'remove');
      await conn.sendMessage(from, { text: `🔨 Banned @${target.split('@')[0]} OTILO!`, mentions: [target] });
    },
    aliases: [],
    args: ['@user'],
    groupAdminRequired: true,
  },
  promote: {
    handler: async (conn, from, args, msg, sender, groupMeta, isAdmin) => {
      if (!isAdmin) throw new Error('❌ Not admin.');
      const ctx = normalizeMessageContent(msg.message)?.extendedTextMessage?.contextInfo;
      let target = (ctx?.stanzaId && ctx?.participant) || null;
      if (!target && ctx?.mentionedJid?.length) {
        target = ctx.mentionedJid[0];  // @mention
      }
      if (!target) {
        const num = args[0]?.replace(/[^0-9]/g, '');
        if (num) target = num + '@s.whatsapp.net';  // raw number
      }
      if (!target) throw new Error('❌ Reply, mention, or provide a number.');
      if (!groupMeta.participants.some(p => p.id === target)) throw new Error('❌ Not in group.');
      await conn.groupParticipantsUpdate(from, [target], 'promote');
      await conn.sendMessage(from, { text: `⬆️ Promoted @${target.split('@')[0]}`, mentions: [target] });
    },
    aliases: ['admin'],
    args: ['@user | number'],
    groupAdminRequired: true,
  },
  demote: {
    handler: async (conn, from, args, msg, sender, groupMeta, isAdmin) => {
      if (!isAdmin) throw new Error('❌ Not admin.');
      const ctx = normalizeMessageContent(msg.message)?.extendedTextMessage?.contextInfo;
      let target = (ctx?.stanzaId && ctx?.participant) || null;
      if (!target && ctx?.mentionedJid?.length) {
        target = ctx.mentionedJid[0];  // @mention
      }
      if (!target) {
        const num = args[0]?.replace(/[^0-9]/g, '');
        if (num) target = num + '@s.whatsapp.net';  // raw number
      }
      if (!target) throw new Error('❌ Reply, mention, or provide a number.');
      if (!groupMeta.participants.some(p => p.id === target)) throw new Error('❌ Not in group.');
      await conn.groupParticipantsUpdate(from, [target], 'demote');
      await conn.sendMessage(from, { text: `⬇️ Demoted @${target.split('@')[0]}`, mentions: [target] });
    },
    aliases: [],
    args: ['@user | number'],
    groupAdminRequired: true,
  },
  delete: {
    handler: async (conn, from, args, msg, sender, groupMeta, isAdmin) => {
      if (!isAdmin) throw new Error('❌ Not admin.');
      const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
      if (!quoted) throw new Error('❌ Reply to a message.');
      const id = msg.message.extendedTextMessage.contextInfo.stanzaId;
      const participant = msg.message.extendedTextMessage.contextInfo.participant;
      if (!id) throw new Error('❌ Could not find message ID.');
      await conn.sendMessage(from, { delete: { remoteJid: from, id, participant: participant || from } });
      await conn.sendMessage(from, { text: '🗑️ Deleted.' });
    },
    aliases: ['del'],
    args: [],
    groupAdminRequired: true,
  },
  mute: {
    handler: async (conn, from) => {
      await conn.groupSettingUpdate(from, 'announcement');
      await conn.sendMessage(from, { text: '🔇 Muted.' });
    },
    aliases: [],
    args: [],
    groupAdminRequired: true,
  },
  unmute: {
    handler: async (conn, from) => {
      await conn.groupSettingUpdate(from, 'not_announcement');
      await conn.sendMessage(from, { text: '🔊 Unmuted.' });
    },
    aliases: [],
    args: [],
    groupAdminRequired: true,
  },
  vv: {
    handler: async (conn, from, args, msg, sender) => {
      const _s = conn.state;
      try {
        const ctx = msg.message?.extendedTextMessage?.contextInfo;
        if (!ctx?.stanzaId) throw new Error('❌ Reply to a view-once message.');

        const rawTarget = args[0]?.replace(/[^0-9]/g, '');
        let targetJid;
        if (rawTarget) {
          targetJid = await resolveJid(rawTarget + '@lid', conn);
          if (!targetJid.endsWith('@s.whatsapp.net')) targetJid = rawTarget + '@s.whatsapp.net';
        } else {
          targetJid = await resolveJid(msg.key.remoteJid || from, conn);
        }
        console.log(`[VV] target=${targetJid}`);

        const quotedRaw = ctx.quotedMessage || {};
        const quotedInner = getViewOnceInner(quotedRaw);
        const quoted = quotedInner || quotedRaw;
        const fullVv = _s.viewOnceCache.get(ctx.stanzaId);
        const mediaSource = normalizeMessageContent(fullVv?.message) || quoted;
        const mediaMsg = getViewOnceMedia(mediaSource) || getViewOnceMedia(quoted);
        const hasMediaUrl = !!(mediaMsg && (mediaMsg.url || mediaMsg.directPath));
        console.log(`[VV] fullCached=${!!fullVv} media=${hasMediaUrl ? 'url' : mediaMsg ? 'no-url' : 'none'} inlineVv=${hasInlineViewOnce(quotedRaw)} quotedKeys=${Object.keys(quotedRaw).join(',')} wrapperKeys=${Object.keys(quotedInner ? quotedRaw : {}).join(',')} mediaKeys=${Object.keys(mediaMsg || {}).join(',')} keyBytes=${mediaMsg?.mediaKey?.length || 0}`);
        const savedVv = getSavedViewOnce(_s, ctx.stanzaId);
        if (savedVv && !hasMediaUrl) {
          await sendSavedViewOnce(conn, targetJid, savedVv);
          console.log(`[VV] served.saved id=${ctx.stanzaId} type=${savedVv.type} bytes=${savedVv.size}`);
          return;
        }
        if (!mediaMsg) throw new Error('Unsupported media type.');

        const quotedMsg = {
          key: { remoteJid: msg.key.remoteJid || from, id: ctx.stanzaId, participant: ctx.participant, fromMe: false },
          message: ctx.quotedMessage
        };
        const rvoSource = fullVv || quotedMsg;
        try {
          await conn.rvo(rvoSource, targetJid);
          console.log('[VV] rvo OK');
        } catch (rvoErr) {
          console.error('[VV] rvo failed:', rvoErr.message);
          const fallbackSaved = getSavedViewOnce(_s, ctx.stanzaId);
          if (fallbackSaved) {
            await sendSavedViewOnce(conn, targetJid, fallbackSaved);
            console.log(`[VV] served.saved id=${ctx.stanzaId} type=${fallbackSaved.type} bytes=${fallbackSaved.size}`);
            return;
          }
          console.log('[VV] rvo fallback');
          const buffer = await downloadMediaMessage(rvoSource, 'buffer', {}, {
            logger: pino({ level: 'silent' }),
            reuploadRequest: conn.updateMediaMessage
          });
          if (!buffer) throw new Error('Download failed.');
          if (mediaSource.imageMessage || quoted.imageMessage) {
            await conn.sendMessage(targetJid, { image: buffer, caption: '📸 View-once revealed!' });
          } else if (mediaSource.videoMessage || quoted.videoMessage) {
            await conn.sendMessage(targetJid, { video: buffer, caption: '🎬 View-once revealed!' });
          } else if (mediaSource.audioMessage || quoted.audioMessage) {
            await conn.sendMessage(targetJid, { audio: buffer, mimetype: 'audio/ogg' });
          }
        }
      } catch (err) {
        console.error('[VV] error:', err.message);
        throw new Error('Failed to reveal view-once message 😭😭');
      }
    },
    aliases: [],
    args: [],
    groupAdminRequired: false,
  },
  monitor: {
    handler: async (conn, from, args, msg, sender) => {
      if (from.endsWith('@g.us')) throw new Error('❌ Only in DMs.');
      const _s = conn.state;
      const botJid = conn.user?.id?.split(':')[0] + '@s.whatsapp.net';
      const sub = args[0]?.toLowerCase();
      if (sub === 'list') {
        const list = [..._s.monitoredNumbers].map(j => `• ${j}`).join('\n') || 'None';
        return conn.sendMessage(from, { text: `📋 Monitored:\n${list}` });
      }
      if (sub === 'clear') {
        _s.monitoredNumbers.clear();
        await saveSessionData(_s);
        return conn.sendMessage(from, { text: '✅ Cleared.' });
      }
      if (sub === 'remove' && args[1]) {
        _s.monitoredNumbers.delete(args[1]);
        await saveSessionData(_s);
        return conn.sendMessage(from, { text: `✅ Stopped monitoring ${args[1]}.` });
      }
      const num = args[0]?.replace(/[^0-9]/g, '');
      if (!num) {
        const ctx = msg.message?.extendedTextMessage?.contextInfo;
        const repliedJid = ctx?.participant;
        if (repliedJid) {
          const normalized = normalizeJid(repliedJid);
          _s.monitoredNumbers.add(normalized);
          await saveSessionData(_s);
          return conn.sendMessage(from, { text: `✅ Monitoring *${normalized}*.` });
        }
        throw new Error('❌ Usage: .monitor <number> or reply.');
      }
      if (num === botJid.split('@')[0]) throw new Error('❌ Cannot monitor yourself.');
      try {
        const ids = await conn.findUserId(num + '@s.whatsapp.net');
        if (ids?.phoneNumber) {
          const normalized = normalizeJid(ids.phoneNumber);
          _s.monitoredNumbers.add(num);
          if (normalized !== num) _s.monitoredNumbers.add(normalized);
          if (ids.lid) {
            const lidNum = normalizeJid(ids.lid);
            if (lidNum && lidNum !== num && lidNum !== normalized) {
              _s.monitoredNumbers.add(lidNum);
              setLidMapping(_s, lidNum, num);
            }
          }
        } else {
          throw new Error('Number not found.');
        }
      } catch (err) {
        _s.monitoredNumbers.add(num);
      }
      await saveSessionData(_s);
      return conn.sendMessage(from, { text: `✅ Monitoring *${num}*.` });
    },
    aliases: ['mon'],
    args: ['<number> | list | remove <number> | clear'],
    groupAdminRequired: false,
  },
  aichat: {
    handler: async (conn, from, args) => {
      const _s = conn.state;
      const sub = args[0]?.toLowerCase();
      if (sub === 'key') {
        const key = args.slice(1).join(' ').trim();
        if (!key) throw new Error('❌ Usage: .aichat key <your_groq_api_key>');
        try {
          const test = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${key}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              model: 'llama-3.3-70b-versatile',
              messages: [{ role: 'user', content: 'hi' }]
            })
          });
          if (!test.ok) throw new Error(`API returned ${test.status}`);
        } catch (e) {
          throw new Error(`❌ Invalid API key: ${e.message}`);
        }
        _s.groqApiKey = key;
        await saveSessionData(_s);
        return conn.sendMessage(from, { text: '✅ Groq API key set and verified.' });
      }
      if (sub === 'add' && args[1]) {
        const num = args[1].replace(/[^0-9]/g, '');
        if (!num) throw new Error('❌ Invalid number.');
        _s.aiTargets.add(num);
        await saveSessionData(_s);
        return conn.sendMessage(from, { text: `✅ AI target added: ${num}` });
      }
      if (sub === 'remove' && args[1]) {
        const num = args[1].replace(/[^0-9]/g, '');
        _s.aiTargets.delete(num);
        await saveSessionData(_s);
        return conn.sendMessage(from, { text: `✅ Removed AI target: ${num}` });
      }
      if (sub === 'list') {
        const users = [..._s.aiTargets].map(n => `• ${n}`).join('\n') || 'None';
        const groups = [..._s.aiGroups].map(j => `• ${j}`).join('\n') || 'None';
        const prompt = _s.aiSystemPrompt ? _s.aiSystemPrompt.slice(0, 60) + (_s.aiSystemPrompt.length > 60 ? '...' : '') : '(none)';
        return conn.sendMessage(from, {
          text: `🎯 AI targets:\n${users}\n\n👥 AI groups:\n${groups}\n\n🧠 System prompt: ${prompt}\n\n📋 All groups: *.listgc*`
        });
      }
      if (sub === 'addgc') {
        const targetJid = args[1]?.trim();
        if (targetJid) {
          if (!isOwnerChat(from, conn, _s)) throw new Error('❌ Owner only.');
          _s.aiGroups.add(targetJid);
          await saveSessionData(_s);
          return conn.sendMessage(from, { text: `✅ AI replies enabled for ${targetJid}.` });
        }
        if (!from.endsWith('@g.us')) throw new Error('❌ Send this in the target group, or use .aichat addgc <jid> from your DM.');
        _s.aiGroups.add(from);
        await saveSessionData(_s);
        return conn.sendMessage(from, { text: `✅ AI replies enabled for this group. Tag or reply to me to chat.` });
      }
      if (sub === 'removegc' && args[1]) {
        _s.aiGroups.delete(args[1]);
        await saveSessionData(_s);
        return conn.sendMessage(from, { text: `✅ Removed AI group.` });
      }
      if ((sub === 'system' || sub === 'prompt') && args.slice(1).join(' ').trim()) {
        _s.aiSystemPrompt = args.slice(1).join(' ').trim();
        await saveSessionData(_s);
        return conn.sendMessage(from, { text: `✅ AI system prompt set.` });
      }
      if ((sub === 'system' || sub === 'prompt') && args[1] === 'clear') {
        _s.aiSystemPrompt = '';
        await saveSessionData(_s);
        return conn.sendMessage(from, { text: `✅ AI system prompt cleared.` });
      }
      if (sub === 'clear' || sub === 'reset' || sub === 'allclear') {
        _s.groqApiKey = '';
        _s.aiTargets.clear();
        _s.aiGroups.clear();
        _s.aiSystemPrompt = '';
        _s.aiConversations.clear();
        await saveSessionData(_s);
        return conn.sendMessage(from, { text: '✅ All AI data cleared (key, targets, groups, prompt, conversations).' });
      }
      if (sub === 'addgc') throw new Error('❌ Send .aichat addgc in the target group, or .aichat addgc <jid> from your DM.');
      throw new Error('❌ Usage: .aichat key <groq_key> | add <num> | remove <num> | list | addgc [jid] | removegc <jid> | system <prompt> | clear');
    },
    aliases: ['ai'],
    args: ['optional'],
    groupAdminRequired: false,
  },
  listgc: {
    handler: async (conn, from) => {
      const _s = conn.state;
      if (!isOwnerChat(from, conn, _s)) throw new Error('❌ Owner only.');
      let groups;
      if (_s.gcCache && Date.now() - _s.gcCache.ts < 5 * 60 * 1000) {
        groups = _s.gcCache.groups;
      } else {
        groups = await conn.groupFetchAllParticipating();
        _s.gcCache = { ts: Date.now(), groups };
      }
      const ids = Object.keys(groups || {});
      if (!ids.length) throw new Error('❌ I am in no groups.');
      const lines = ids.map(jid => `• ${(groups[jid].subject || '?').slice(0, 40)} — ${jid}`);
      const header = `📋 *All groups I'm in (${ids.length}):*`;
      const maxTextLength = 55000;
      const chunks = [];
      let chunk = header + '\n';
      for (const line of lines) {
        const addition = `\n${line}`;
        if (chunk.length + addition.length > maxTextLength) {
          chunks.push(chunk);
          chunk = line;
        } else {
          chunk += addition;
        }
      }
      chunks.push(chunk);
      for (let i = 0; i < chunks.length; i++) {
        await conn.sendMessage(from, { text: chunks[i] });
        if (i < chunks.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 3500 + Math.floor(Math.random() * 1000)));
        }
      }
    },
    aliases: ['lgc'],
    args: [],
    groupAdminRequired: false,
  },
  id: {
    handler: async (conn, from, args, msg, sender, groupMeta, isAdmin, botJid) => {
      const ctx = getCommandContextInfo(msg.message);
      const mentioned = ctx?.mentionedJid || [];
      const targets = [];
      const addTarget = (jid) => { if (jid && !targets.includes(jid)) targets.push(jid); };
      for (const jid of mentioned) addTarget(jid);
      if (!targets.length && ctx?.participant) addTarget(ctx.participant);
      if (!targets.length && String(from).endsWith('@g.us')) {
        const details = await getIdDetails(conn, groupMeta?.id || from, groupMeta);
        await conn.sendMessage(from, { text: formatIdDetails(details, 'Group ID') });
        return;
      }
      if (!targets.length) {
        const botJidValue = botJid || conn.user?.id || `${conn.state?.ownerNumber || ''}@s.whatsapp.net`;
        const details = {
          kind: 'Bot',
          raw: conn.user?.id || botJidValue,
          jid: botJidValue,
          lid: conn.user?.lid || null
        };
        await conn.sendMessage(from, { text: formatIdDetails(details, 'Bot ID') });
        return;
      }
      const blocks = [];
      for (const target of targets) {
        const details = await getIdDetails(conn, target, groupMeta);
        blocks.push(formatIdDetails(details, targets.length > 1 ? `ID ${blocks.length + 1}` : 'ID'));
      }
      await conn.sendMessage(from, { text: blocks.filter(Boolean).join('\n\n') });
    },
    aliases: ['jid'],
    args: [],
    groupAdminRequired: false,
  },
  ghost: {
    handler: async (conn, from, args) => {
      const targetNum = String(args[0] || '').replace(/[^0-9]/g, '');
      let target = from;
      let text;
      if (targetNum && targetNum.length > 6) {
        target = targetNum + '@s.whatsapp.net';
        text = args.slice(1).join(' ').trim();
      } else {
        text = args.join(' ').trim();
      }
      if (!text) throw new Error('�?O Usage: .ghost [number] <text>');
      const words = text.split(' ');
      const lines = [];
      let cur = '';
      for (const w of words) {
        if ((cur + ' ' + w).trim().length > 40) { lines.push(cur.trim()); cur = w; }
        else cur += ' ' + w;
      }
      if (cur.trim()) lines.push(cur.trim());
      if (!lines.length) lines.push('👻');
      const lineHeight = 36;
      const padY = 30;
      const w = 500;
      const h = Math.max(120, lines.length * lineHeight + padY * 2);
      const tspan = lines.map((l, i) => `<tspan x="${w/2}" dy="${i === 0 ? 0 : lineHeight}">${l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</tspan>`).join('');
      const svg = `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">
        <rect width="100%" height="100%" rx="16" fill="#0f172a"/>
        <rect x="2" y="2" width="${w-4}" height="${h-4}" rx="14" fill="none" stroke="#334155" stroke-width="1"/>
        <text x="${w/2}" y="${padY + 24}" text-anchor="middle" fill="#e2e8f0" font-size="22" font-family="sans-serif">${tspan}</text>
        <text x="${w - 14}" y="${h - 10}" text-anchor="end" fill="#475569" font-size="11" font-family="monospace">👻 ghost</text>
      </svg>`;
      if (!image.hasSharp) throw new Error('Image rendering is unavailable on this build.');
      let imgBuf;
      try {
        imgBuf = await image.svgToPng(svg);
      } catch (err) {
        console.error('[GHOST] image render failed:', err.message);
        throw new Error(`Ghost image render failed: ${err.message}`);
      }
      console.log(`[GHOST] send target=${target.endsWith('@g.us') ? 'group' : target.endsWith('@lid') ? 'lid' : 'user'} wrapper=viewOnce imageBytes=${imgBuf.length} textLength=${text.length}`);
      await conn.sendMessage(target, { image: imgBuf, mimetype: 'image/png', viewOnce: true });
    },
    aliases: [],
    args: ['optional'],
    groupAdminRequired: false,
  },
  tagall: {
    handler: async (conn, from, args, msg, sender, groupMeta) => {
      if (!from.endsWith('@g.us')) throw new Error('❌ Only in groups.');
      const meta = groupMeta || await getGroupMeta(conn, from);
      const botJid = conn.user?.id?.split(':')[0] + '@s.whatsapp.net';
      const participants = meta.participants.filter(p => p.id !== botJid);
      const allJids = participants.map(p => p.id);
      const text = args.join(' ');
      const msgText = text ? `\n\n${text}` : '';
      await conn.sendMessage(from, { text: `👥 *CYPHER MD* is calling everyone!${msgText}`, mentions: allJids });
    },
    aliases: ['tag', 'everyone'],
    args: ['message (optional)'],
    groupAdminRequired: false,
  },
  antilink: {
    handler: async (conn, from, args, msg, sender, groupMeta, isAdmin, botJid) => {
      const _s = conn.state;
      const { sub, target, replyTo, remote, meta } = await resolveGroupCmd(conn, from, args, _s);
      if (!remote && !isAdmin) throw new Error('❌ Not admin.');
      const gm = meta || groupMeta;
      const isBotAdmin = gm?.participants?.some(p => {
        if (!p.admin) return false;
        const botPn = conn.user?.id || '';
        const botLid = conn.user?.lid || null;
        return areJidsSameUser(p.id, botPn) || (botLid && areJidsSameUser(p.id, botLid));
      });
      if (!isBotAdmin) throw new Error('❌ I must be admin.');
      if (sub === 'on') {
        _s.antilinkEnabled.set(target, true);
        await conn.sendMessage(replyTo, { text: '🛡️ Anti-link ON.' });
        return;
      }
      if (sub === 'off') {
        _s.antilinkEnabled.delete(target);
        _s.antilinkWarnings.delete(target);
        await conn.sendMessage(replyTo, { text: '🛡️ Anti-link OFF.' });
        return;
      }
      if (sub === 'whitelist') {
        const action = args[1]?.toLowerCase();
        const domain = args[2]?.toLowerCase();
        if (action === 'add' && domain) {
          linkWhitelist.add(domain);
          await conn.sendMessage(replyTo, { text: `✅ Added ${domain}.` });
        } else if (action === 'remove' && domain) {
          linkWhitelist.delete(domain);
          await conn.sendMessage(replyTo, { text: `✅ Removed ${domain}.` });
        } else {
          const list = [...linkWhitelist].join('\n• ');
          await conn.sendMessage(replyTo, { text: `📋 Whitelisted:\n• ${list}` });
        }
        return;
      }
      const status = _s.antilinkEnabled.has(target) ? 'ON' : 'OFF';
      await conn.sendMessage(replyTo, { text: `🛡️ Anti-link is ${status}.` });
    },
    aliases: ['al'],
    args: ['on|off|whitelist'],
    groupAdminRequired: true,
  },
  antistatus: {
    handler: async (conn, from, args, msg, sender, groupMeta, isAdmin, botJid) => {
      const _s = conn.state;
      const { sub, target, replyTo, remote, meta } = await resolveGroupCmd(conn, from, args, _s);
      if (!remote && !isAdmin) throw new Error('❌ Not admin.');
      const gm = meta || groupMeta || await getGroupMeta(conn, target);
      if (sub === 'on') {
        _s.antistatusEnabled.set(target, true);
        await conn.sendMessage(replyTo, {
          text: `🚫 *ANTI-STATUS ACTIVATED*\n\n` +
            `From now on, each member may tag this group in their status only 3 times per day.\n` +
            `On the 3rd violation, the member will be automatically removed from the group.\n` +
            `\n*Rules:*\n` +
            `• Tagging this group in your status counts as 1 violation.\n` +
            `• After 3 violations in one day → you are kicked.\n` +
            `• The counter resets daily.\n\n` +
            `Be responsible. 🙏`
        });
        await saveSessionData(_s);
        return;
      }
      if (sub === 'off') {
        _s.antistatusEnabled.delete(target);
        _s.antistatusCounts.clear();
        await conn.sendMessage(replyTo, { text: '🚫 Anti-status OFF.' });
        await saveSessionData(_s);
        return;
      }
      const status = _s.antistatusEnabled.has(target) ? 'ON' : 'OFF';
      await conn.sendMessage(replyTo, { text: `🚫 Anti-status is ${status}.` });
    },
    aliases: ['as'],
    args: ['on|off'],
    groupAdminRequired: true,
  },
antispam: {
    handler: async (conn, from, args, msg, sender, groupMeta, isAdmin, botJid) => {
      const _s = conn.state;
      const { sub, target, replyTo, remote } = await resolveGroupCmd(conn, from, args, _s);
      if (!remote && !isAdmin) throw new Error('❌ Not admin.');
      if (sub === 'on') {
        _s.antispamEnabled.set(target, true);
        await conn.sendMessage(replyTo, { text: '🛡️ Anti-spam ON.' });
        await saveSessionData(_s);
        return;
      }
      if (sub === 'off') {
        _s.antispamEnabled.delete(target);
        await conn.sendMessage(replyTo, { text: '🛡️ Anti-spam OFF.' });
        await saveSessionData(_s);
        return;
      }
      const status = _s.antispamEnabled.has(target) ? 'ON' : 'OFF';
      await conn.sendMessage(replyTo, { text: `🛡️ Anti-spam is ${status}.` });
    },
    aliases: ['aspam'],
    args: ['on|off'],
    groupAdminRequired: true,
  },
  welcome: {
    handler: async (conn, from, args, msg, sender, groupMeta, isAdmin) => handleGreetingCommand('welcome', conn, from, args, msg, sender, groupMeta, isAdmin),
    aliases: ['welcomemsg'],
    args: ['optional'],
    groupAdminRequired: true,
  },
  farewell: {
    handler: async (conn, from, args, msg, sender, groupMeta, isAdmin) => handleGreetingCommand('farewell', conn, from, args, msg, sender, groupMeta, isAdmin),
    aliases: ['goodbye', 'byemsg'],
    args: ['optional'],
    groupAdminRequired: true,
  },
  autostatusview: {
    handler: async (conn, from, args, msg, sender) => {
      const _s = conn.state;
      if (!isOwnerChat(from, conn, _s)) throw new Error('Owner only.');
      const sub = String(args[0] || '').toLowerCase();
      if (sub === 'on') {
        _s.autoStatusView = true;
        await saveSessionData(_s);
        await conn.sendMessage(from, { text: 'Auto status view ON.' });
        return;
      }
      if (sub === 'off') {
        _s.autoStatusView = false;
        await saveSessionData(_s);
        await conn.sendMessage(from, { text: 'Auto status view OFF.' });
        return;
      }
      await conn.sendMessage(from, { text: `Auto status view is ${_s.autoStatusView ? 'ON' : 'OFF'}.\nUsage: .autostatusview on|off` });
    },
    aliases: ['autoviewstatus', 'asv'],
    args: ['on|off'],
    groupAdminRequired: false,
  },
  autostatuslike: {
    handler: async (conn, from, args, msg, sender) => {
      const _s = conn.state;
      if (!isOwnerChat(from, conn, _s)) throw new Error('Owner only.');
      const sub = String(args[0] || '').toLowerCase();
      if (sub === 'on') {
        _s.autoStatusLike = true;
        await saveSessionData(_s);
        await conn.sendMessage(from, { text: 'Auto status like ON.' });
        return;
      }
      if (sub === 'off') {
        _s.autoStatusLike = false;
        await saveSessionData(_s);
        await conn.sendMessage(from, { text: 'Auto status like OFF.' });
        return;
      }
      await conn.sendMessage(from, { text: `Auto status like is ${_s.autoStatusLike ? 'ON' : 'OFF'}.\nUsage: .autostatuslike on|off` });
    },
    aliases: ['autolikestatus', 'asl'],
    args: ['on|off'],
    groupAdminRequired: false,
  },
  contacts: {
    handler: async (conn, from, args) => {
      const _s = conn.state;
      if (!isOwnerChat(from, conn, _s)) throw new Error('Owner only.');
      const cfg = ensureContactRefresh(_s);
      const sub = String(args[0] || '').toLowerCase();
      if (sub === 'refresh') {
        const ok = scheduleContactRefresh(conn, _s, 'manual', 0);
        await conn.sendMessage(from, {
          text: ok
            ? 'Contact refresh requested in background.\nThis asks your phone to re-sync its contact list.\nCheck growth with .contacts in about 30 seconds.\nCommands keep working while it runs.'
            : 'Contact refresh is already queued or busy.\nCheck status with .contacts.'
        });
        return;
      }
      const people = canonicalContactPeople(_s);
      const total = people.size;
      let lidOnly = 0;
      for (const person of people.values()) if (!person.pn) lidOnly++;
      const rawTotal = _s.knownContacts?.size || 0;
      const last = cfg.lastRequestAt ? new Date(cfg.lastRequestAt).toLocaleString() : 'never';
      const before = Number(cfg.lastBefore) || 0;
      const added = before > 0 ? Math.max(0, total - before) : 0;
      await conn.sendMessage(from, { text: [
        `Status audience: ${total} people`,
        `This is how many people your status can be shown to — NOT your phone contact count.`,
        `It includes phone contacts, LID-only contacts, old chats and group contacts WhatsApp has synced.`,
        `Raw IDs stored: ${rawTotal} (phone + LID merged)`,
        `LID-only (no phone link): ${lidOnly}`,
        Number.isFinite(AUS_MAX_AUDIENCE)
          ? `Status audience cap: ${AUS_MAX_LABEL}`
          : 'Status audience cap: none - all reachable people included',
        Number.isFinite(AUS_MAX_AUDIENCE)
          ? `Auto-refresh: ON when under ${AUS_MAX_LABEL}, max once per 24h`
          : 'Auto-refresh: ON, max once per 24h',
        `Last refresh: ${last}${cfg.lastReason ? ` (${cfg.lastReason})` : ''}`,
        `Added since last refresh: +${added}`,
        '',
        'If the number looks low, your phone has not synced everyone yet.',
        'Run .contacts refresh to ask your phone to re-sync.',
        'Syncing runs in the background and does not block commands.'
      ].join('\n') });
    },
    aliases: ['contact', 'syncedcontacts'],
    args: ['optional'],
    groupAdminRequired: false,
  },
  autoupdatestatus: {
    handler: async (conn, from, args, msg, sender) => {
      const _s = conn.state;
      if (!isOwnerChat(from, conn, _s)) throw new Error('Owner only.');
      const cfg = ensureAutoUpdateStatus(_s);
      const sub = String(args[0] || '').toLowerCase();
      const hours = () => (cfg.intervalMs / 3600000).toFixed(cfg.intervalMs % 3600000 ? 1 : 0);
      const when = (ts) => ts ? new Date(ts).toLocaleString() : 'not scheduled';
      const contactCount = countKnownPeople(_s);
      const rawContactCount = _s.knownContacts?.size || 0;
      const capped = Number.isFinite(AUS_MAX_AUDIENCE) && contactCount > AUS_MAX_AUDIENCE;
      const audienceLabel = contactCount
        ? `all reachable people (${contactCount}${capped ? `, capped ${AUS_MAX_LABEL}` : ''})`
        : 'tracked lists fallback';
      const summary = () => [
        `Auto-update status: ${cfg.enabled ? 'ON' : 'OFF'}`,
        `Items: ${cfg.items.length}`,
        `Audience: ${audienceLabel}${cfg.audience.length ? ` + ${cfg.audience.length} extra` : ''}`,
        `Audience = everyone your status can be shown to, not your phone contact count.`,
        `Audience cap: ${Number.isFinite(AUS_MAX_AUDIENCE) ? AUS_MAX_LABEL : 'none (all reachable people)'}`,
        `Interval: ${hours()}h`,
        `Next post: ${when(cfg.nextAt)}`,
        `Last post: ${when(cfg.lastAt)}`,
        `Posted statuses: ${cfg.posted.length}${cfg.posted.length ? ' (see .aus list)' : ''}`,
        'Manual delete in WhatsApp only hides it for you; use .aus revoke <name> or .aus revokeall.',
        cfg.lastError ? `Last error: ${cfg.lastError.slice(0, 160)}` : '',
        'Check/refresh synced contacts: .contacts'
      ].filter(Boolean).join('\n');

      if (!sub || sub === 'status') {
        await conn.sendMessage(from, { text: summary() });
        return;
      }
      if (sub === 'refresh' || sub === 'contacts') {
        const ok = scheduleContactRefresh(conn, _s, 'manual', 0);
        await conn.sendMessage(from, {
          text: ok
            ? 'Contact refresh requested in background.\nCheck growth with .contacts in about 30 seconds.'
            : 'Contact refresh is already queued or busy.\nCheck status with .contacts.'
        });
        return;
      }
      if (sub === 'on') {
        cfg.enabled = true;
        cfg.nextAt = cfg.items.length ? Date.now() : Date.now() + cfg.intervalMs;
        await saveSessionData(_s);
        startAutoUpdateStatusScheduler(conn);
        await conn.sendMessage(from, {
          text: cfg.items.length
            ? `Auto-update status ON.\n${cfg.items.length} item(s) queued. Next post starts within 30s.`
            : `Auto-update status ON, but there are no items yet.\nUse .aus add <text> or send an image captioned .aus add [caption].`
        });
        return;
      }
      if (sub === 'off' || sub === 'stop') {
        cfg.enabled = false;
        await saveSessionData(_s);
        await conn.sendMessage(from, { text: 'Auto-update status OFF. Saved items were kept.' });
        return;
      }
      if (sub === 'every') {
        const value = Number(args[1]);
        if (!Number.isFinite(value) || value < 1 || value > 720) {
          throw new Error('Usage: .aus every <hours> (1-720).');
        }
        cfg.intervalMs = Math.round(value * 60 * 60 * 1000);
        cfg.nextAt = Date.now() + cfg.intervalMs;
        await saveSessionData(_s);
        await conn.sendMessage(from, { text: `Auto-update interval set to ${value}h. Next post: ${when(cfg.nextAt)}.` });
        return;
      }
      if (sub === 'audience') {
        const action = String(args[1] || '').toLowerCase();
        if (!action || action === 'list') {
          const list = cfg.audience.join('\n') || 'None';
          const known = countKnownPeople(_s);
          await conn.sendMessage(from, { text: `Auto-update status extra audience (${cfg.audience.length}):\n${list}\n\nAll known contacts are included automatically (${known} people).\nThis list only adds people outside that set.\n\nUsage: .aus audience add <number|jid>\n.aus audience remove <number|jid>\n.aus audience clear` });
          return;
        }
        if (action === 'clear') {
          cfg.audience = [];
          await saveSessionData(_s);
          await conn.sendMessage(from, { text: 'Auto-update status audience cleared.' });
          return;
        }
        if (action !== 'add' && action !== 'remove') {
          throw new Error('Usage: .aus audience add|remove <number|jid>|list|clear');
        }
        const value = autoStatusAudienceEntry(args.slice(2).join(' ') || args[2]);
        if (!value) throw new Error('Usage: .aus audience add|remove <number|jid>');
        if (action === 'remove') {
          cfg.audience = cfg.audience.filter(entry => entry !== value);
        } else if (!cfg.audience.includes(value)) {
          cfg.audience.push(value);
        }
        await saveSessionData(_s);
        await conn.sendMessage(from, {
          text: `Auto-update audience ${action === 'add' ? 'added' : 'removed'}: ${value}\nTotal: ${cfg.audience.length}`
        });
        return;
      }
      if (sub === 'add') {
        const captionOverride = args.slice(1).join(' ').trim();
        const ctx = getCommandContextInfo(msg.message);
        const quoted = ctx?.quotedMessage;
        const selfContent = normalizeMessageContent(msg.message) || {};
        const selfImage = selfContent.imageMessage;
        if (quoted?.imageMessage) {
          const caption = captionOverride || quoted.imageMessage.caption || '';
          const mediaMsg = {
            key: { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant, fromMe: false },
            message: { imageMessage: quoted.imageMessage }
          };
          await addAutoUpdateStatusItem(conn, _s, {
            kind: 'image',
            msg: mediaMsg,
            imageMessage: quoted.imageMessage,
            caption
          });
          await conn.sendMessage(from, {
            text: `Image status saved. Caption: ${caption ? `"${caption}"` : '(none)'}.\nTotal items: ${cfg.items.length}.`
          });
          return;
        }
        if (selfImage) {
          await addAutoUpdateStatusItem(conn, _s, {
            kind: 'image',
            msg,
            imageMessage: selfImage,
            caption: captionOverride
          });
          await conn.sendMessage(from, {
            text: `Image status saved. Caption: ${captionOverride ? `"${captionOverride}"` : '(none)'}.\nTotal items: ${cfg.items.length}.`
          });
          return;
        }
        if (captionOverride) {
          await addAutoUpdateStatusItem(conn, _s, { kind: 'text', text: captionOverride });
          await conn.sendMessage(from, { text: `Text status saved. Total items: ${cfg.items.length}.` });
          return;
        }
        const quotedContent = normalizeMessageContent(quoted) || {};
        const quotedText = quotedContent.conversation || quotedContent.extendedTextMessage?.text || '';
        if (quotedText) {
          await addAutoUpdateStatusItem(conn, _s, { kind: 'text', text: quotedText });
          await conn.sendMessage(from, { text: `Quoted text saved. Total items: ${cfg.items.length}.` });
          return;
        }
        throw new Error('Usage: .aus add <text>, send an image captioned .aus add [caption], or reply to an image/text with .aus add.');
      }
      if (sub === 'list') {
        const sections = [];
        if (cfg.items.length) {
          const lines = cfg.items.map((item, i) => {
            const next = i === (cfg.index % cfg.items.length) ? ' <- next' : '';
            if (item.kind === 'image') return `${i + 1}. image ${item.file || 'missing-file'}${item.caption ? ` (${item.caption.slice(0, 40)})` : ''}${next}`;
            return `${i + 1}. text: ${String(item.text || '').slice(0, 60)}${next}`;
          });
          sections.push(`Saved items (${cfg.items.length}):\n${lines.join('\n')}`);
        } else {
          sections.push('Saved items: none. Add with .aus add ...');
        }
        if (cfg.posted.length) {
          const postedLines = cfg.posted.map(p => `- ${p.name} (${p.kind}, ${new Date(p.postedAt).toLocaleString()}, id ${p.id})`);
          sections.push(`Posted statuses (${cfg.posted.length}):\n${postedLines.join('\n')}\nRevoke one: .aus revoke <name|status-id>\nRevoke all: .aus revokeall`);
        } else {
          sections.push('Posted statuses: none yet.');
        }
        await conn.sendMessage(from, { text: sections.join('\n\n') });
        return;
      }
      if (sub === 'remove') {
        const n = Number(args[1]);
        if (!Number.isInteger(n) || n < 1 || n > cfg.items.length) {
          throw new Error('Usage: .aus remove <item-number>. Use .aus list to see items.');
        }
        const removedIndex = n - 1;
        const removed = cfg.items[removedIndex];
        if (removed?.kind === 'image' && removed.file) {
          try {
            fs.unlinkSync(path.join(autoStatusMediaDir(_s.phoneNumber), removed.file));
            console.log(`[AUS] remove file=${removed.file}`);
          } catch (err) {
            console.error(`[AUS] remove.file.failed file=${removed.file} error=${err.message}`);
          }
        }
        cfg.items.splice(removedIndex, 1);
        if (cfg.index > removedIndex) cfg.index--;
        if (cfg.index >= cfg.items.length) cfg.index = 0;
        await saveSessionData(_s);
        await conn.sendMessage(from, { text: `Removed item ${n}. Total items: ${cfg.items.length}.` });
        return;
      }
      if (sub === 'clear') {
        let removedFiles = 0;
        for (const item of cfg.items) {
          if (item.kind !== 'image' || !item.file) continue;
          try {
            fs.unlinkSync(path.join(autoStatusMediaDir(_s.phoneNumber), item.file));
            removedFiles++;
          } catch (err) {
            console.error(`[AUS] clear.file.failed file=${item.file} error=${err.message}`);
          }
        }
        console.log(`[AUS] clear items=${cfg.items.length} filesRemoved=${removedFiles}`);
        cfg.items = [];
        cfg.index = 0;
        cfg.nextAt = 0;
        cfg.lastError = '';
        await saveSessionData(_s);
        await conn.sendMessage(from, { text: `Auto-update status items cleared. Removed ${removedFiles} image file(s).` });
        return;
      }
      if (sub === 'preview') {
        const n = Number(args[1] || (cfg.index + 1));
        if (!Number.isInteger(n) || n < 1 || n > cfg.items.length) {
          throw new Error('Usage: .aus preview <item-number>. Use .aus list to see items.');
        }
        const item = cfg.items[n - 1];
        if (item.kind === 'image') {
          const file = path.join(autoStatusMediaDir(_s.phoneNumber), item.file || '');
          if (!item.file || !fs.existsSync(file)) throw new Error(`Image file missing: ${item.file || 'none'}`);
          await conn.sendMessage(from, {
            image: fs.readFileSync(file),
            caption: `Preview ${n}/${cfg.items.length}${item.caption ? `\n${item.caption}` : ''}`
          });
        } else {
          await conn.sendMessage(from, {
            text: `Preview ${n}/${cfg.items.length}\n\n${item.text || ''}`
          });
        }
        return;
      }
      if (sub === 'revoke') {
        const name = args.slice(1).join(' ').trim();
        if (!name) {
          const hint = cfg.posted.length ? `\nPosted: ${cfg.posted.map(p => p.name).join(', ')}` : '';
          throw new Error(`Usage: .aus revoke <name|status-id>.${hint}`);
        }
        const entry = findPostedStatus(cfg, name);
        let revokeId = entry?.id || '';
        let revokeKey = entry?.key || null;
        let revokeLabel = entry?.name || '';
        if (!entry) {
          const looksLikeId = /^[A-Za-z0-9]{16,64}$/.test(name) && !/\s/.test(name);
          if (!looksLikeId) throw new Error(`No posted status named "${name}". Use .aus list to see posted statuses.`);
          revokeId = name;
          revokeLabel = name;
          console.log(`[AUS] revoke.by-id id=${name}`);
        }
        if (conn._ausRevokeBusy) {
          await conn.sendMessage(from, { text: 'A revoke job is already running. Wait for it to finish.' });
          return;
        }
        console.log(`[AUS] revoke.queue name=${revokeLabel} id=${revokeId} stored=${entry ? 'yes' : 'no'}`);
        await conn.sendMessage(from, {
          text: `Revoke started for "${revokeLabel}" (id ${revokeId}).\nTrying original device, bare PN, current device, LID, and no-participant keys in the background.\nOther commands stay responsive.`
        });
        void runStatusRevokeJob(conn, _s, [{ id: revokeId, key: revokeKey, label: revokeLabel, stored: entry || null }], 'single', from);
        return;
      }
      if (sub === 'revokeall' || sub === 'revoke-all') {
        const targets = new Map();
        for (const p of cfg.posted) {
          if (p?.id) targets.set(p.id, { id: p.id, key: p.key, label: p.name, stored: p });
        }
        for (const raw of args.slice(1).map(v => String(v || '').trim()).filter(Boolean)) {
          if (!/^[A-Za-z0-9]{16,64}$/.test(raw)) continue;
          if (!targets.has(raw)) {
            targets.set(raw, { id: raw, key: { remoteJid: 'status@broadcast', id: raw, fromMe: true }, label: raw, stored: null });
          }
        }
        if (!targets.size) {
          await conn.sendMessage(from, { text: 'Nothing to revoke.' });
          return;
        }
        if (conn._ausRevokeBusy) {
          await conn.sendMessage(from, { text: 'A revoke job is already running. Wait for it to finish.' });
          return;
        }
        const list = [...targets.values()];
        console.log(`[AUS] revokeall.queue count=${list.length} stored=${cfg.posted.length}`);
        await conn.sendMessage(from, {
          text: `Revoke-all started for ${list.length} status(es).\nTrying multiple key variants in the background; other commands stay responsive.`
        });
        void runStatusRevokeJob(conn, _s, list, 'all', from);
        return;
      }
      if (sub === 'posted' || sub === 'revokes' || sub === 'statuses') {
        if (!cfg.posted.length) {
          await conn.sendMessage(from, { text: 'No posted statuses stored.' });
          return;
        }
        const lines = cfg.posted.map((p, i) => `${i + 1}. ${p.name} - ${p.kind} - ${new Date(p.postedAt).toLocaleString()} - id ${p.id}`);
        await conn.sendMessage(from, { text: `Posted statuses (${cfg.posted.length}):\n${lines.join('\n')}\n\nRevoke one: .aus revoke <name|status-id>\nRevoke all: .aus revokeall` });
        return;
      }
      if (sub === 'forget' || sub === 'unpost') {
        const name = args.slice(1).join(' ').trim();
        if (!name) throw new Error('Usage: .aus forget <name|status-id>.');
        const entry = findPostedStatus(cfg, name) || cfg.posted.find(p => p.id === name);
        if (!entry) throw new Error(`No posted status "${name}" stored.`);
        cfg.posted = cfg.posted.filter(p => p !== entry);
        await saveSessionData(_s);
        await conn.sendMessage(from, { text: `Removed "${entry.name}" from the posted list. The status itself was not changed.` });
        return;
      }
      if (sub === 'post') {
        let requestedIndex = null;
        let requestedName = '';
        if (args[1] !== undefined) {
          const raw1 = String(args[1]).trim();
          const maybeIndex = Number(raw1);
          if (raw1 !== '' && Number.isFinite(maybeIndex)) {
            const n = maybeIndex;
            if (!Number.isInteger(n) || n < 1 || n > cfg.items.length) {
              throw new Error('Usage: .aus post [item-number] [name]. Use .aus list to see items.');
            }
            requestedIndex = n - 1;
            requestedName = args.slice(2).join(' ').trim();
          } else {
            requestedName = args.slice(1).join(' ').trim();
          }
        }
        const result = await postAutoUpdateStatus(conn, _s, 'manual', true, requestedIndex, requestedName);
        if (!result.ok) throw new Error(`Cannot post status: ${result.reason}.`);
        const posted = cfg.items[result.index];
        const postedLabel = posted?.kind === 'image'
          ? `image ${posted.file || ''}`
          : `text "${String(posted?.text || '').slice(0, 60)}"`;
        await conn.sendMessage(from, {
          text: `Posted item ${result.index + 1}/${result.total}: ${postedLabel}.\nSaved as "${result.name}". Revoke with .aus revoke ${result.name}\nMessage id: ${result.sent?.key?.id || 'none'}\nNext post: ${when(result.nextAt)}`
        });
        return;
      }
      await conn.sendMessage(from, {
        text: `${summary()}\n\nUsage:\n.aus on|off|stop\n.aus every <hours>\n.aus add <text>\n.aus add (reply to image/text)\n.aus list (saved items + posted statuses)\n.aus preview <number>\n.aus remove <number>\n.aus clear\n.aus post [number] [name]\n.aus posted\n.aus revoke <name|status-id>\n.aus revokeall [status-id...]\n.aus forget <name|status-id>\n.aus audience add|remove <number|jid> (extra viewers)\n\nAudience = everyone your status can be shown to, not your phone contact count.\nManually deleting a status in WhatsApp only hides it for you; others still see it. Use .aus revoke <name> or .aus revokeall to delete it for everyone.\nImages: send an image with caption .aus add [caption], or reply to an image with .aus add.`
      });
    },
    aliases: ['aus', 'autostatusupdate', 'statusupdate'],
    args: ['optional'],
    groupAdminRequired: false,
  },
  help: {
    handler: async (conn, from) => {
      const helpText = `🤖 *Welcome to CYPHER MD* 🤖\n\n` +
        `Hi there! I'm CYPHER MD, a powerful WhatsApp bot crafted by *CYPHER.DEV*. ` +
        `Think of me as your personal assistant inside WhatsApp — I can manage groups, ` +
        `download media, monitor activity, reveal view-once messages, and much more. ` +
        `Below is a complete tour of everything I can do, how to use each command, ` +
        `and what to expect.\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `🔰 *GENERAL COMMANDS*\n\n` +
        `• *.ping* / *.p*\n  Checks if I'm online and responding. If I'm alive, I'll reply with "Pong!" — ` +
        `a quick way to test my connection.\n\n` +
        `• *.time*\n  Shows the current server time (the machine I'm running on). Useful if you're ` +
        `curious about my system clock.\n\n` +
        `• *.runtime* / *.uptime*\n  Tells you how long I've been running since my last restart. ` +
        `Handy for knowing if I just rebooted or if I've been online for days.\n\n` +
        `• *.stats*\n  Displays command usage statistics — how many commands have been attempted ` +
        `and how many succeeded. Gives you an idea of how active I've been.\n\n` +
        `• *.testimg*\n  Tests the media pipeline by sending a simple test image. ` +
        `Useful to verify that media uploads are working correctly.\n\n` +
        `• *.play* / *.song* / *.yt* <name or URL>\n  Downloads audio from YouTube. ` +
        `Provide a song name to search or a direct YouTube URL. The audio is sent as an MP3. ` +
        `⚠️ Temporarily unavailable.\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `🛠️ *UTILITY COMMANDS*\n\n` +
        `• *.reverse* / *.r <text>*\n  Reverses the text you provide. Example: *.reverse hello* → "olleh". ` +
        `Works with any text. No weird characters will break it.\n\n` +
        `• *.quote*\n  Replies to a message to quote it with style. Not to be confused with the "?" ` +
        `view-once trick — this is just a fancy quote bot. Usage: reply to any message with .quote.\n\n` +
        `• *.bio*\n  Shows your current WhatsApp bio/status text. Just send .bio in any chat and I'll ` +
        `fetch the status of the person you reply to, or your own if no reply.\n\n` +
        `• *.getpp* [@user]\n  Gets the profile picture of a user. Reply to their message or mention ` +
        `them. If no user is specified, I'll grab your own profile picture.\n\n` +
        `• *.sticker* / *.s*\n  Converts an image or video into a WhatsApp sticker. Reply to an image ` +
        `or video with .sticker. Images become static stickers; short videos become animated stickers ` +
        `with their original sound on the Android app.\n\n` +
        `• *.toimage* / *.ti*\n  Converts a sticker back into a regular image. Reply to any sticker ` +
        `with .toimage. Animated stickers will become a static image (first frame).\n\n` +
        `• *.id* / *.jid*\n  Shows JID/LID IDs. In a group with no target it returns the group ID. ` +
        `Reply to a message or mention/tag someone to get their ID. In a private chat with no target ` +
        `it returns the bot's own ID.\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `👁️ *VIEW-ONCE & MONITORING*\n\n` +
        `• *.monitor* / *.mon <number>*\n  Adds a phone number to my watchlist. I will silently save ` +
        `every message that person sends in any group we share — including view-once media, text, images, and captions. ` +
        `View-once messages are forwarded to you immediately when captured. ` +
        `Deleted/recalled messages are also forwarded automatically. How to use:\n` +
        `  - *.monitor 2348012345678* — watch a number\n` +
        `  - *.monitor list* — show all monitored numbers\n` +
        `  - *.monitor remove 2348012345678* — stop watching\n` +
        `  - *.monitor clear* — remove all\n  ` +
        `⚠️ Only works in your message yourself interface. Cannot monitor my own number.\n\n` +
        `• *.vv* (reply to a view-once or recalled message)\n  Reveals a view-once message or a ` +
        `deleted message that was captured by .monitor. Reply to the view-once stub or the ` +
        `[Media] placeholder and I'll extract the content. How it handles the revealed content ` +
        `depends on whether you specify a target number after .vv — if not, it sends the reveal ` +
        `to the current chat. ⚠️ Only works if the VV has already been delivered with content ` +
        `(not all VVs arrive as stubs).\n\n` +
        `? *.autostatusview on|off*\n  Automatically views all WhatsApp statuses as they arrive.\n\n` +
        `? *.autostatuslike on|off*\n  Automatically likes all WhatsApp statuses as they arrive.\n\n` +
        `• *.autoupdatestatus* / *.aus*\n  Schedules the bot to post a saved image or text status every 24h (rotating). ` +
        `Send an image with caption *.aus add [caption]* or reply to media/text with *.aus add*. ` +
        `Use *.aus on|off|every <hours>|audience add <number>|list|preview <n>|remove <n>|clear|post [n] [name]|posted|revoke <name|status-id>|revokeall|forget <name|status-id>* to manage it. ` +
        `Each post is saved with a name you choose; *.aus revoke <name|status-id>* deletes that status but keeps the saved item. ` +
        `*.aus revokeall* deletes every stored posted status (old pre-feature posts expire on their own). ` +
        `*.aus forget <name|status-id>* only removes a record from the posted list, without touching WhatsApp.\n\n` +
        `• *???* (reply to a view-once message)\n  A simpler, more private alternative to .vv. ` +
        `Reply to ANY view-once message with ??? (three question marks, no dot) and I'll extract ` +
        `the content and send it directly to YOUR DM — even if the VV is in a group chat. ` +
        `The sender never knows. If the VV is a stub (no content yet), I'll silently request ` +
        `a re-send and forward it to your DM when it arrives. ⚠️ Only works for you (the bot ` +
        `owner) — others can't use this.\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `🛡️ *GROUP MANAGEMENT (Admin only)*\n\n` +
        `These commands only work in groups where I'm an admin, and only for you:\n\n` +
        `• *.kick* — Remove a member from the group. Reply to their message or use .kick @mention.\n` +
        `• *.removeunreact* — Reply to a message to preview who reacted (LID/JID-safe) and who will be removed; then reply to the same message with *.removeunreact confirm* within 5 minutes to execute. Use *.removeunreact force* if reactions were not tracked.\n` +
        `• *.warn* — Issue a warning to a member. 4 warnings = auto-kick.\n` +
        `• *.unwarn* — Remove a warning from a member. Resets their warning count.\n` +
        `• *.ban* — Ban a member. Alias for remove. Same as .kick.\n` +
        `• *.delete* — Delete a message I sent. Reply to my message with .delete.\n` +
        `• *.mute* — Mute a member (restrict from sending messages in the group).\n` +
        `• *.unmute* — Unmute a previously muted member.\n` +
        `• *.antilink on|off* — Toggle anti-link protection. When on, I'll delete messages ` +
        `containing links and warn the sender. 3 warnings = auto-kick. '.antilink' toggles ` +
        `for the current group only.\n` +
        `• *.antistatus on|off* — Toggle anti-status protection. Members who tag this group ` +
        `in their WhatsApp status get 3 warnings per day; on the 3rd they are auto-kicked.\n` +
        `• *.antispam on|off* — Toggle anti-spam rate limiting for this group. When on, ` +
        `members sending more than 5 messages in 4 seconds get warned; after 5 strikes they ` +
        `are auto-kicked. Always active in DM.\n` +
        `• *.welcome on|off|set|reset|status* — Configure the auto-welcome message for new members. ` +
        `Uses the new member's profile picture with your caption. Variables: ${GREETING_VARIABLES}. Use \\n for a new line.\n` +
        `• *.farewell on|off|set|reset|status* — Configure the auto-farewell message when members leave. ` +
        `Aliases: .goodbye, .byemsg. Same variables as .welcome.\n` +
        `  Both can be used in the group or from your self DM with the group JID/LID as the last argument.\n` +
        `• *.tagall* / *.tag* — Mention all group members in a message. Use with a message ` +
        `to broadcast an announcement.\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `🤖 *AI CHAT*\n\n` +
        `• *.aichat key <groq_key>*\n  Sets a Groq API key for AI chat features. ` +
        `The key is verified immediately — if it's invalid, you'll get an error. ` +
        `Once set, the bot can respond to messages from target numbers.\n\n` +
        `• *.aichat add <number>*\n  Add a phone number as an AI target. When that ` +
        `person sends any message, the bot will auto-reply using Groq AI.\n\n` +
        `• *.aichat remove <number>*\n  Remove a number from AI targets.\n\n` +
        `• *.aichat list*\n  Show all AI targets, AI-enabled groups, and the current ` +
        `system prompt. Also lists *every group I'm in* with its name and JID, ` +
        `marked ✅ if AI is already enabled there.\n\n` +
        `• *.aichat system <prompt>*\n  Set a custom system prompt for the AI. ` +
        `This changes the bot's personality and behavior in all AI replies.\n\n` +
        `• *.aichat system clear*\n  Clears the custom system prompt.\n\n` +
        `• *.aichat addgc*\n  Send this in a group to enable AI replies there. ` +
        `When someone tags or replies to the bot, it will respond with Groq AI.\n\n` +
        `• *.aichat addgc <jid>*\n  Owner-only, from your DM. Enables AI replies in a ` +
        `group remotely without typing in it. See *.aichat list* for group names + JIDs.\n\n` +
        `• *.aichat removegc <jid>*\n  Remove a group from AI-enabled groups.\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `👻 *GHOST COMMAND*\n\n` +
        `• *.ghost [number] <text>*\n  Sends a message as a view-once (disappearing) ` +
        `message. If a number is provided, it sends to that number; otherwise ` +
        `it sends to the current chat.\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `💡 *TIPS & NOTES*\n\n` +
        `• All commands start with a dot (.). The only exception is ??? which is a bare command.\n` +
        `• You can use aliases — e.g. .p for .ping, .mon for .monitor, .s for .sticker.\n` +
        `• Most commands work in both DMs and groups unless stated otherwise.\n` +
        `• .antilink, .tagall, .kick, .warn, etc. only work in groups and require me to be admin.\n` +
        `• .monitor and ??? are owner-only commands.\n` +
        `• View-once reveal (???) sends the content to your DM silently — no trace in the original chat.\n` +
        `• If a command doesn't work, make sure you're using the correct format and that I have ` +
        `the necessary permissions (admin in groups).\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `Thank you for using CYPHER MD! 🙏\n\n` +
        `I hope I serve you well. If you encounter any issues or have feature requests, ` +
        `please reach out to my creator, *CYPHER.DEV*. Enjoy the ride! 🚀\n\n` +
        `*— >CYPHER MD, built by CYPHER.DEV*`;
      await sendCommandMenu(conn, from);
    },
    aliases: ['h'],
    args: [],
    groupAdminRequired: false,
  },
  play: {
    handler: async (conn, from, args, msg, sender) => {
      const _s = conn.state;
      const playModes = new Map([
        ['vn', 'ptt'], ['ptt', 'ptt'], ['voice', 'ptt'], ['true', 'ptt'],
        ['audio', 'audio'], ['mp3', 'audio'], ['false', 'audio']
      ]);
      const choiceKey = `${from}|${normalizeJid(sender || from)}`;
      const pendingChoice = _s.playChoices.get(choiceKey);
      let mode = 'audio';
      let modeExplicit = false;
      let workArgs = args;
      const lastArg = workArgs[workArgs.length - 1]?.toLowerCase();
      if (playModes.has(lastArg)) {
        mode = playModes.get(lastArg);
        modeExplicit = true;
        workArgs = workArgs.slice(0, -1);
      }
      let query = workArgs.join(' ');
      if (!query) throw new Error('❌ Usage: .play <song name or YouTube URL> [audio|vn]');
      let url = query;
      let title = query;
      let chosen = null;

      const isDirect = /^https?:\/\//i.test(query) || /^[\w-]{11}$/.test(query);
      if (!isDirect && /^\d+$/.test(query) && pendingChoice) {
        if (Date.now() - pendingChoice.ts >= PLAY_CHOICE_TTL_MS) {
          _s.playChoices.delete(choiceKey);
          throw new Error('❌ That result list expired. Send .play <song name> again.');
        }
        const picked = pendingChoice.results[Number(query) - 1];
        if (!picked) throw new Error(`❌ Pick a number between 1 and ${pendingChoice.results.length}.`);
        chosen = picked;
        url = picked.url;
        title = picked.title;
        if (!modeExplicit && pendingChoice.mode) mode = pendingChoice.mode;
        _s.playChoices.delete(choiceKey);
      }

      const downloadWithYtDlp = async (target) => {
        const cookiesSrc = process.env.COOKIES_PATH || '/etc/secrets/cookies.txt';
        const cookiesFile = path.join(os.tmpdir(), 'yt-cookies.txt');

        const getCookiesPath = () => {
          if (fs.existsSync(cookiesSrc)) {
            try {
              fs.copyFileSync(cookiesSrc, cookiesFile);
              return cookiesFile;
            } catch (_) {
              return null;
            }
          }
          return null;
        };

        const buildArgs = (targetUrl, useCookies) => {
          const a = ['--no-check-certificates', '--no-warnings', '--quiet',
            '--extractor-args', 'youtube:player_client=android_vr,ios_downgraded',
            '--force-ipv4', '-S', 'res:360', '-o', '-'];
          const cp = useCookies ? getCookiesPath() : null;
          if (cp) a.push('--cookies', cp);
          const proxy = process.env.YT_PROXY;
          if (proxy) a.push('--proxy', proxy);
          a.push(targetUrl);
          return a;
        };

        const exec = (execArgs, useCookies) => new Promise((resolve, reject) => {
          execFile(ytDlpPath, execArgs, { maxBuffer: 100 * 1024 * 1024, encoding: 'buffer' }, (err, stdout, stderr) => {
            if (err && !stdout?.length) {
              const msg = stderr?.toString()?.split('\n')?.filter(l => l && !l.includes('WARNING'))?.pop() || err.message;
              reject({ error: new Error(msg), execArgs, useCookies, stderr: stderr?.toString() });
            } else {
              resolve(stdout);
            }
          });
        });

        let buffer = null;
        for (const useCookies of [true, false]) {
          const cookieFileExists = fs.existsSync(cookiesSrc);
          if (useCookies && !cookieFileExists) continue;
          try {
            buffer = await exec(buildArgs(target, useCookies), useCookies);
            break;
          } catch (e) {
            const msg = e.error?.message || '';
            const isRetryable = /sign in|confirm you.*bot|requested format.*not available/i.test(msg);
            if (!isRetryable || !useCookies) throw e.error;
          }
        }
        if (!buffer?.length) throw new Error('yt-dlp returned no audio');
        return buffer;
      };

      try {
        if (!isDirect && !chosen) {
          const search = await youtube.searchSongs(query, { limit: 5 });
          const results = search.results;
          if (!results.length) throw new Error(`❌ No results found for "${query}".`);
          const best = results[0];
          const second = results[1];
          const margin = best.score - (second ? second.score : 0);
          const coreTitle = (value) => String(value || '').toLowerCase()
            .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
            .replace(/[^a-z0-9]+/g, ' ')
            .split(' ')
            .filter((word) => word && !['the', 'a', 'an', 'official', 'video', 'audio', 'lyrics', 'lyric', 'hd', 'hq', 'mv', 'music', 'song', 'version', 'full'].includes(word))
            .join(' ');
          const sameSong = Boolean(second && best.official && second.official && coreTitle(best.title) === coreTitle(second.title));
          const strongMatch = best.official || best.views >= 1e6 || best.kind === 'song' || best.artistMatch;
          const strongSongMatch = best.ratio >= 1 && best.penalty === 0 && (best.titleMatched || 0) >= 1 && strongMatch;
          const strongArtistMatch = best.ratio >= 1 && best.penalty === 0 && (best.titleMatched || 0) === 0
            && (best.kind === 'song' ? best.artistMatch : (best.official && best.views >= 1e7));
          const confident = results.length === 1
            || (best.ratio >= 0.8 && best.penalty === 0 && strongMatch && (margin >= 0.3 || sameSong || strongSongMatch || strongArtistMatch));
          console.log(`[PLAY] search queryLength=${query.length} source=${search.source} results=${results.length} bestScore=${Number(best.score.toFixed(3))} ratio=${Number(best.ratio.toFixed(2))} titleMatched=${best.titleMatched || 0} penalty=${best.penalty} kind=${best.kind} artist="${String(best.artist || '').slice(0, 40)}" artistMatch=${best.artistMatch} isMusic=${best.isMusic} lyrics=${best.lyrics} official=${best.official} views=${best.views} margin=${Number(margin.toFixed(3))} sameSong=${sameSong} strongSong=${strongSongMatch} strongArtist=${strongArtistMatch} confident=${confident}`);
          if (!confident && results.length > 1) {
            _s.playChoices.set(choiceKey, { ts: Date.now(), results, mode });
            const lines = results.map((r, i) => {
              const duration = r.duration || (r.seconds ? `${Math.floor(r.seconds / 60)}:${String(r.seconds % 60).padStart(2, '0')}` : '');
              return `${i + 1}. ${r.title}\n   ${r.channel}${duration ? ` • ${duration}` : ''}`;
            });
            const modeHint = mode === 'ptt' ? 'voice note' : 'audio';
            await conn.sendMessage(from, { text: `🔎 *Results for "${query}":*\n\n${lines.join('\n\n')}\n\nReply *.play <number>* (1-${results.length}) to pick as ${modeHint}.\nOr *.play <number> vn* / *.play <number> audio* to choose the format.` });
            return;
          }
          chosen = best;
          url = best.url;
          title = best.title;
        }

        const cleanTitle = (value) => String(value || '')
          .replace(/[\[(](?:official\s*)?(?:music\s*)?(?:video|audio|lyric[s]?|visuali[sz]er|hd|hq|mv|4k|remaster(?:ed)?)[^\])]*[\])]/ig, ' ')
          .replace(/\s{2,}/g, ' ')
          .trim();
        const splitTrack = (rawTitle, channel) => {
          const titleText = cleanTitle(rawTitle);
          const parts = titleText.split(/\s+[-–—]\s+/);
          let artist = channel || '';
          let song = titleText;
          if (parts.length >= 2) {
            const maybeArtist = parts[0].trim();
            const maybeSong = parts.slice(1).join(' - ').trim();
            const reuploader = /\b(tv|lyrics?|vibes|naija|9ja|production|records|media|entertainment|sound|hype|promo|studio)\b/i;
            if (maybeArtist && (!artist || artist === 'Unknown' || /vevo|topic/i.test(artist) || reuploader.test(artist))) artist = maybeArtist;
            if (maybeSong) song = maybeSong;
          }
          if (/^https?:\/\//i.test(song) || /^[\w-]{11}$/.test(song)) song = 'audio';
          artist = artist.replace(/\s*[-–—]?\s*(vevo|topic)\s*$/i, '').trim();
          return { song: song || 'audio', artist: artist || 'Unknown' };
        };

        let meta = chosen
          ? { title: chosen.title, channel: chosen.artist || chosen.channel, thumbnail: chosen.thumbnail }
          : await youtube.getVideoMeta(url).catch(() => null);
        if (!meta) meta = { title: '', channel: '', thumbnail: '' };
        if (!meta.title) meta.title = title;
        if (title === query) title = meta.title || title;
        const track = splitTrack(meta.title || query, meta.channel);
        let thumbId = '';
        try { thumbId = youtube.getVideoId(url); } catch (_) {}
        const thumbnail = meta.thumbnail || (thumbId ? `https://i.ytimg.com/vi/${thumbId}/hqdefault.jpg` : '');
        const caption = `🎵 Fetching *${track.song}* by ${track.artist}`;
        try {
          if (thumbnail) await conn.sendMessage(from, { image: { url: thumbnail }, caption });
          else await conn.sendMessage(from, { text: caption });
        } catch (thumbErr) {
          console.error(`[PLAY] thumbnail failed id=${thumbId || 'none'} hasThumbnail=${Boolean(thumbnail)} error=${thumbErr.message} stack=${thumbErr.stack || '<none>'}`);
          await conn.sendMessage(from, { text: caption });
        }

        const variants = mode === 'ptt'
          ? [{ key: 'ogg', format: 'ogg', ptt: true }]
          : [{ key: 'mp3', format: 'mp3', ptt: false }];

        const succeeded = [];
        const failures = [];
        for (const variant of variants) {
          try {
            let result;
            try {
              result = await youtube.downloadAudio(url, variant.format);
            } catch (youtubeErr) {
              if (variant.format === 'ogg' || !process.env.YT_DLP_ENABLED || !fs.existsSync(ytDlpPath)) throw youtubeErr;
              result = await downloadWithYtDlp(url);
            }

            const buffer = Buffer.isBuffer(result) ? result : result?.buffer;
            if (!buffer?.length) throw new Error('Empty audio');
            const mimetype = result?.mimetype || audioMime(buffer);
            const seconds = result?.seconds || audioSeconds(buffer);
            // Voice notes must be ogg/opus. If only mp4/aac could be fetched, send it
            // as a normal audio message instead of failing the command.
            const sendAsPtt = variant.ptt && /ogg|opus/i.test(mimetype);
            console.log(`[PLAY-TEST] from=${from} mode=${mode} variant=${variant.key} bytes=${buffer.length} mimetype=${mimetype} ptt=${sendAsPtt} seconds=${seconds || 'none'} waveformLength=${result?.waveform?.length || 0} headHex=${buffer.subarray(0, 16).toString('hex')} ftypOffset=${buffer.indexOf(Buffer.from('ftyp'))}`);
            await conn.sendMessage(from, {
              audio: buffer,
              mimetype,
              ptt: sendAsPtt,
              ...(seconds && { seconds }),
              ...(sendAsPtt && result?.waveform && { waveform: result.waveform })
            });
            succeeded.push(variant.key);
          } catch (variantErr) {
            failures.push(`${variant.key}: ${variantErr.message}`);
            console.error(`[PLAY-TEST] failed variant=${variant.key} reason=${variantErr.message} stack=${variantErr.stack || '<none>'}`);
          }
        }
        if (!succeeded.length) {
          console.error(`[PLAY] unavailable title=${title} failures=${failures.join(' | ')}`);
          await conn.sendMessage(from, {
            text: `❌ Your request for "${title}" was not met due to some internal issues. It is currently unavailable for the moment.`
          });
          return;
        }
        if (failures.length) console.warn(`[PLAY] partial failures title=${title} failures=${failures.join(' | ')}`);
      } catch (err) {
        console.error(`[PLAY] failed title=${title} error=${err.message} stack=${err.stack || '<none>'}`);
        const friendly = /^(❌|No results)/.test(err.message)
          ? err.message
          : `❌ Your request for "${title}" was not met due to some internal issues. It is currently unavailable for the moment.`;
        await conn.sendMessage(from, { text: friendly });
      }
    },
    aliases: ['song', 'yt', 'audio'],
    args: ['<song name or URL> [audio|vn]'],
    groupAdminRequired: false,
  },
  menu: {
    handler: async (conn, from) => {
      await sendMenuList(conn, from);
    },
    aliases: ['m'],
    args: [],
    groupAdminRequired: false,
  },
};

const COMMAND_MENU_GROUPS = [
  {
    title: 'BASIC & INFORMATION',
    commands: ['.ping', '.time', '.runtime', '.stats', '.id', '.bio', '.getpp', '.testimg', '.menu', '.help']
  },
  {
    title: 'UTILITY & MEDIA',
    commands: ['.reverse', '.quote', '.sticker', '.toimage', '.fx', '.play', '.ghost', '.listgc', '.aichat', '.vv', '.monitor', '.autostatusview']
  },
  {
    title: 'GROUP MANAGEMENT',
    commands: ['.kick', '.removeunreact', '.warn', '.unwarn', '.ban', '.promote', '.demote', '.delete', '.mute', '.unmute', '.tagall', '.antilink']
  },
  {
    title: 'PROTECTION & STATUS',
    commands: ['.antistatus', '.antispam', '.welcome', '.farewell', '.autoupdatestatus', '.autostatuslike', '.contacts', '???']
  }
];

const COMMAND_HELP = {
  ping: { purpose: 'Checks if CYPHER MD is online.', usage: '.ping', example: '.ping', requirements: 'none' },
  time: { purpose: 'Shows current server time.', usage: '.time', example: '.time', requirements: 'none' },
  runtime: { purpose: 'Shows how long CYPHER MD has been running.', usage: '.runtime', example: '.runtime', requirements: 'none' },
  stats: { purpose: 'Shows command usage, groups, uptime, and memory.', usage: '.stats', example: '.stats', requirements: 'none' },
  id: { purpose: 'Shows JID/LID IDs.', usage: '.id [@user|reply]', example: '.id', requirements: 'none' },
  bio: { purpose: 'Shows WhatsApp bio/status.', usage: '.bio', example: '.bio', requirements: 'none' },
  getpp: { purpose: 'Gets a profile picture.', usage: '.getpp [@user|number|reply]', example: '.getpp @user', requirements: 'optional target' },
  testimg: { purpose: 'Tests image sending.', usage: '.testimg', example: '.testimg', requirements: 'none' },
  menu: { purpose: 'Lists every command in the bot.', usage: '.menu', example: '.menu', requirements: 'owner in current bot' },
  help: { purpose: 'Opens the interactive command poll with full usage details.', usage: '.help', example: '.help', requirements: 'owner in current bot' },
  reverse: { purpose: 'Reverses text.', usage: '.reverse <text>', example: '.reverse hello', requirements: 'text required' },
  quote: { purpose: 'Sends a random quote.', usage: '.quote', example: '.quote', requirements: 'none' },
  sticker: { purpose: 'Turns an image into a sticker.', usage: 'reply to an image with .sticker', example: 'reply to image + .sticker', requirements: 'reply to image' },
  toimage: { purpose: 'Turns a sticker back into an image.', usage: 'reply to a sticker with .toimage', example: 'reply to sticker + .toimage', requirements: 'reply to sticker' },
  fx: { purpose: 'Applies audio effects to a voice note.', usage: '.fx <nightcore|slowed|bass|8d|robot|chipmunk|deep> [audio]', example: 'reply to voice note + .fx nightcore', requirements: 'reply to a voice note or audio message', extra: 'Returns a voice note by default; add "audio" to get an audio file. Limits: 3 min / 16 MB. Use .fx list for effect descriptions.' },
  play: { purpose: 'Downloads and sends YouTube audio.', usage: '.play <song name or YouTube URL> [audio|vn]', example: '.play song name vn', requirements: 'query required' },
  ghost: { purpose: 'Sends a view-once image with text.', usage: '.ghost [number] <text>', example: '.ghost hello', requirements: 'text required' },
  listgc: { purpose: 'Lists groups CYPHER MD is in.', usage: '.listgc', example: '.listgc', requirements: 'owner' },
  aichat: { purpose: 'Controls AI chat, targets, groups, key, and prompt.', usage: '.aichat key|add|remove|list|addgc|removegc|system|prompt|clear', example: '.aichat add 234...', requirements: 'owner; Groq key for AI replies', extra: 'Subcommands include key, add, remove, list, addgc [jid], removegc <jid>, system <prompt>, system clear, prompt, clear.' },
  vv: { purpose: 'Reveals view-once media.', usage: 'reply to view-once with .vv [number]', example: 'reply + .vv', requirements: 'reply to view-once media' },
  monitor: { purpose: 'Manages watched numbers.', usage: '.monitor <number>|list|remove <number>|clear', example: '.monitor list', requirements: 'owner' },
  autostatusview: { purpose: 'Automatically views WhatsApp statuses.', usage: '.autostatusview on|off', example: '.autostatusview on', requirements: 'owner' },
  kick: { purpose: 'Removes a member.', usage: '.kick [@user|number|reply]', example: '.kick @user', requirements: 'group admin; bot admin' },
  removeunreact: { purpose: 'Shows non-reactors and removes them after confirm.', usage: 'reply with .removeunreact [confirm|force|self]', example: '.removeunreact confirm', requirements: 'group admin; bot admin; reply to message' },
  warn: { purpose: 'Warns a member; 4 warnings kick.', usage: '.warn [@user|number|reply]', example: '.warn @user', requirements: 'group admin; bot admin' },
  unwarn: { purpose: 'Removes a warning.', usage: '.unwarn [@user|number|reply]', example: '.unwarn @user', requirements: 'group admin; bot admin' },
  ban: { purpose: 'Removes a member.', usage: '.ban [@user|number|reply]', example: '.ban @user', requirements: 'group admin; bot admin' },
  promote: { purpose: 'Promotes a member to admin.', usage: '.promote [@user|number|reply]', example: '.promote @user', requirements: 'group admin; bot admin' },
  demote: { purpose: 'Removes admin from a member.', usage: '.demote [@user|number|reply]', example: '.demote @user', requirements: 'group admin; bot admin' },
  delete: { purpose: 'Deletes a replied message.', usage: 'reply with .delete', example: 'reply + .delete', requirements: 'group admin; bot admin; reply' },
  mute: { purpose: 'Makes group announcement-only.', usage: '.mute', example: '.mute', requirements: 'group admin; bot admin; groups only' },
  unmute: { purpose: 'Makes group normal again.', usage: '.unmute', example: '.unmute', requirements: 'group admin; bot admin; groups only' },
  tagall: { purpose: 'Mentions all group members.', usage: '.tagall [message]', example: '.tagall hello', requirements: 'group admin; bot admin; groups only' },
  antilink: { purpose: 'Toggles anti-link protection.', usage: '.antilink on|off', example: '.antilink on', requirements: 'group admin; bot admin; groups only' },
  antistatus: { purpose: 'Toggles anti-status protection.', usage: '.antistatus on|off', example: '.antistatus on', requirements: 'group admin; bot admin; groups only' },
  antispam: { purpose: 'Toggles anti-spam protection.', usage: '.antispam on|off', example: '.antispam on', requirements: 'group admin; groups only' },
  welcome: { purpose: 'Controls new-member welcome message.', usage: '.welcome on|off|set|reset|status', example: '.welcome on', requirements: 'group admin' },
  farewell: { purpose: 'Controls member-left farewell message.', usage: '.farewell on|off|set|reset|status', example: '.farewell on', requirements: 'group admin' },
    autoupdatestatus: { purpose: 'Posts saved image/text statuses and revokes them by name or status ID.', usage: '.autoupdatestatus on|off|every|audience|add|list|preview|remove|clear|post [n] [name]|posted|revoke <name|status-id>|revokeall [status-id...]|forget <name|status-id>|refresh', example: '.aus post 1 holiday', requirements: 'owner', extra: 'The audience is everyone your status can be shown to (phone contacts + LID-only + historical chats/groups), NOT your phone contact count. .aus audience only adds extra viewers. Send image with .aus add [caption] or reply to media/text with .aus add. Every post is saved with the name you choose and the posting device key; .aus revoke <name|status-id> deletes that status with a chunked audience and auto-clears the posted record, keeping the saved item. .aus revokeall deletes every stored posted status; old pre-feature posts expire on their own. .aus forget <name|status-id> only removes a record from the posted list without touching WhatsApp. Manually deleting a status in the WhatsApp UI only hides it for you; other people still see it. Use .aus revoke <name> or .aus revokeall to delete it for everyone. .aus list shows saved items and posted statuses. Use .contacts to check synced contacts.' },
  contacts: { purpose: 'Shows who your status can be shown to, and refreshes that audience.', usage: '.contacts [refresh]', example: '.contacts', requirements: 'owner', extra: 'This is the STATUS AUDIENCE, not your phone contact count. It includes phone contacts, LID-only contacts, old chats and group contacts WhatsApp has synced. If the number looks low, run .contacts refresh to ask your phone to re-sync; it runs in the background and does not block commands. Status posts use this audience; set AUS_MAX_AUDIENCE if you want a safety cap.' },
  autostatuslike: { purpose: 'Automatically likes WhatsApp statuses.', usage: '.autostatuslike on|off', example: '.autostatuslike on', requirements: 'owner' },
  '???': { purpose: 'Privately reveals view-once media to owner DM.', usage: 'reply to view-once with ???', example: 'reply + ???', requirements: 'owner; reply to view-once' }
};

function commandNameKey(name) {
  return name === '???' ? '???' : String(name || '').replace(/^\./, '').toLowerCase();
}

function formatCommandHelp(name) {
  const key = commandNameKey(name);
  const cmd = commands[key];
  const meta = COMMAND_HELP[key] || {};
  const aliases = key === '???' ? [] : (cmd?.aliases || []).map(alias => `.${alias}`);
  const aliasText = aliases.length ? aliases.join(', ') : 'none';
  const usage = meta.usage || `.${key}`;
  const requirements = meta.requirements || (cmd?.groupAdminRequired ? 'group admin; bot admin; groups only' : 'none');
  const lines = [
    `*COMMAND:* *${name}*`,
    `*Aliases:* ${aliasText}`,
    `*Purpose:* ${meta.purpose || 'No extra note.'}`,
    `*Usage:* ${usage}`,
    `*Arguments:* ${cmd?.args?.length ? cmd.args.join(', ') : 'none'}`,
    `*Example:* ${meta.example || usage}`,
    `*Requirements:* ${requirements}`
  ];
  if (meta.extra) lines.push(`*Note:* ${meta.extra}`);
  return lines.join('\n\n');
}

async function sendCommandHelp(conn, from, selectedCommands) {
  const blocks = selectedCommands.map(formatCommandHelp);
  const chunks = [];
  let current = '';
  for (const block of blocks) {
    if (current && current.length + block.length + 2 > 3500) {
      chunks.push(current);
      current = '';
    }
    current += `${current ? '\n\n----------------\n\n' : ''}${block}`;
  }
  if (current) chunks.push(current);
  if (!chunks.length) chunks.push('No commands selected.');
  for (const chunk of chunks) {
    await conn.sendMessage(from, { text: chunk });
  }
}

function pollCreation(message) {
  return message?.pollCreationMessage || message?.pollCreationMessageV2 || message?.pollCreationMessageV3 || message?.pollCreationMessageV5 || message?.pollCreationMessageV6 || null;
}

function pollKeyId(key) {
  return key?.id || '';
}

async function handlePollUpdateMessage(conn, store, msg) {
  const content = normalizeMessageContent(msg?.message);
  const update = content?.pollUpdateMessage;
  if (!update) return;
  const key = msg.key || {};
  const creationKey = update.pollCreationMessageKey || {};
  const id = creationKey.id || '';
  if (!id) return;
  const stored = store.get(id);
  if (!stored) return;
  const message = stored.message || {};
  const pollEncKey = message.messageContextInfo?.messageSecret;
  if (!pollEncKey) return;

  const meId = jidNormalizedUser(conn.user?.id || '');
  const meLid = jidNormalizedUser(conn.user?.lid || '');
  const keyAuthor = (target, normalized) => {
    try { return getKeyAuthor(target, normalized); } catch { return ''; }
  };
  const voterCandidates = [
    key.participant,
    key.remoteJid,
    key.participantAlt,
    key.remoteJidAlt,
    key.fromMe ? conn.user?.lid : undefined,
    key.fromMe ? conn.user?.id : undefined,
    key.fromMe ? meLid : undefined,
    key.fromMe ? meId : undefined
  ].filter(Boolean).map(value => jidNormalizedUser(value));
  const creatorCandidates = [
    keyAuthor(creationKey, meId),
    keyAuthor(creationKey, meLid),
    creationKey.participant,
    creationKey.remoteJid,
    creationKey.participantAlt,
    creationKey.remoteJidAlt,
    creationKey.fromMe ? conn.user?.lid : undefined,
    creationKey.fromMe ? conn.user?.id : undefined,
    conn.user?.lid,
    conn.user?.id,
    meLid,
    meId
  ].filter(Boolean).map(value => jidNormalizedUser(value));
  const voterOptions = [...new Set(voterCandidates.filter(Boolean))];
  const creatorOptions = [...new Set(creatorCandidates.filter(Boolean))];

  let vote = null;
  for (const voterJid of voterOptions) {
    for (const pollCreatorJid of creatorOptions) {
      try {
        vote = decryptPollVote(update.vote, { pollEncKey, pollCreatorJid, pollMsgId: id, voterJid });
        break;
      } catch {}
    }
    if (vote) break;
  }
  if (!vote) return;

  const senderTimestampMs = Number(update.senderTimestampMs || Date.now());
  updateMessageWithPollUpdate(stored, { pollUpdateMessageKey: key, vote, senderTimestampMs });
  store.set(id, stored);

  const creation = pollCreation(message);
  const isDonePoll = String(creation?.name || '').toLowerCase() === 'done' &&
    (creation?.options || []).some(option => String(option.optionName || '').toLowerCase() === 'done');
  if (!isDonePoll) return;
  const chatJid = creationKey.remoteJid || stored.key?.remoteJid || key.remoteJid || '';
  if (!chatJid) return;
  const selected = selectedCommandsForUser(store, meId, meId);
  await sendCommandHelp(conn, chatJid, selected);
}

async function sendCommandMenu(conn, from) {
  const store = conn.pollStore || new Map();
  const pause = (ms) => new Promise(resolve => setTimeout(resolve, ms));
  const intro = `🤖 *CYPHER MD COMMAND MENU*\n\nPick *done* in the last poll only when you're done with selections.`;
  await conn.sendMessage(from, { text: intro });
  await pause(1500);
  for (const group of COMMAND_MENU_GROUPS) {
    const values = group.commands.filter(name => name === '???' || commands[commandNameKey(name)]).slice(0, 12);
    const sent = await conn.sendMessage(from, {
      poll: {
        name: group.title,
        values,
        selectableCount: values.length
      }
    });
    if (sent?.key?.id) {
      store.set(sent.key.id, sent);
      console.log(`[POLL] stored id=${sent.key.id} messageKeys=${Object.keys(sent.message || {}).join(',')} secretLength=${sent.message?.messageContextInfo?.messageSecret?.length || 0}`);
    }
    await pause(1500);
  }
  const done = await conn.sendMessage(from, {
    poll: {
      name: 'DONE',
      values: ['done', 'thanks for using cypher MD'],
      selectableCount: 1
    }
  });
  if (done?.key?.id) {
    store.set(done.key.id, done);
    console.log(`[POLL] stored id=${done.key.id} messageKeys=${Object.keys(done.message || {}).join(',')} secretLength=${done.message?.messageContextInfo?.messageSecret?.length || 0}`);
  }
}

async function sendMenuList(conn, from) {
  const sections = COMMAND_MENU_GROUPS.map(group => `*${group.title}*\n${group.commands.join(', ')}`);
  await conn.sendMessage(from, {
    text: `🤖 *CYPHER MD COMMANDS*\n\n${sections.join('\n\n')}\n\nUse *.help* to open the interactive command poll and understand each command.`
  });
}

function selectedCommandsForUser(store, userJid, meId) {
  const selected = [];
  for (const stored of store.values()) {
    const creation = pollCreation(stored.message);
    if (!creation) continue;
    const pollName = String(creation.name || '');
    if (pollName.toLowerCase() === 'done') continue;
    const aggregated = getAggregateVotesInPollMessage(stored, meId);
    for (const option of aggregated) {
      if (!option.voters.includes(userJid)) continue;
      const value = String(option.name || '');
      if (COMMAND_MENU_GROUPS.some(group => group.commands.includes(value)) && !selected.includes(value)) selected.push(value);
    }
  }
  return selected;
}

const aliasMap = new Map();
for (const [cmdName, cmd] of Object.entries(commands)) {
  aliasMap.set(cmdName, cmdName);
  for (const alias of cmd.aliases) aliasMap.set(alias, cmdName);
}

async function executeCommand(conn, from, commandName, args, msg, sender, groupMeta, isAdmin, botJid) {
  const _s = conn.state;
  if (conn.health) {
    conn.health.lastCommandAt = Date.now();
    finishHealthProbe(conn, 'command:' + commandName);
    if (conn.health.staleSince || conn.health.needsRepair) {
      console.log(`[HEALTH] command.recovered phone=${_s.phoneNumber} previousReason=${conn.health.staleReason || 'none'}`);
      conn.health.staleChecks = 0;
      conn.health.staleSince = 0;
      conn.health.staleReason = '';
      conn.health.needsRepair = false;
      healthRecoveryAt.delete(_s.phoneNumber);
    }
  }
  _s.totalCommandsAttempted++;
  const cmd = commands[commandName];
  if (!cmd) { console.error(`[CMD] Command "${commandName}" not found in registry`); return false; }
  console.log(`[CMD] Executing "${commandName}" args=[${args.join(', ')}] admin=${isAdmin}`);
  try {
    if (cmd.args.length > 0 && !args.length && cmd.args[0] !== 'optional') {
      throw new Error(`❌ Missing argument: ${cmd.args[0]}`);
    }
    await cmd.handler(conn, from, args, msg, sender, groupMeta, isAdmin, botJid);
    _s.totalCommandsSucceeded++;
    console.log(`[CMD] "${commandName}" succeeded`);
    return true;
  } catch (err) {
    console.error(`[CMD] "${commandName}" error:`, err.message);
    console.error(`[CMD] Stack:`, err.stack);
    const selfError = commandName === 'removeunreact' && args.some(a => String(a).toLowerCase() === 'self');
    const errorTarget = selfError ? ((conn.state?.ownerNumber) || normalizeJid(sender) || normalizeJid(conn.user?.id)) + '@s.whatsapp.net' : from;
    await conn.sendMessage(errorTarget, { text: err.message || '❌ Error.' });
    return false;
  }
}

function addGroupIfNew(state, groupJid) {
  if (!state) return;
  if (!state.userGroups.has(groupJid)) state.userGroups.add(groupJid);
  state.currentGroups.add(groupJid);
}
function removeGroup(state, groupJid) { if (state) state.currentGroups.delete(groupJid); }

// ────────────────────────────────────────────────────────────────────
// Main bot start function
// ────────────────────────────────────────────────────────────────────
async function startBot(phoneNumber, socket, _useDbIgnored, preloadedState, preloadedSaveCreds, accountType = 'normal') {
  const normalizedType = String(accountType || '').toLowerCase() === 'business' ? 'business' : 'normal';
  if (isConnecting.get(phoneNumber)) {
    console.log('[TRACE] bot.skip phone=' + phoneNumber + ' reason=connecting');
    return;
  }
  console.log('[TRACE] bot.start phone=' + phoneNumber + ' accountType=' + normalizedType + ' preloaded=' + !!preloadedState);
  isConnecting.set(phoneNumber, true);

  let state, saveCreds;
  try {
    if (preloadedState) {
      state = preloadedState;
      saveCreds = preloadedSaveCreds || (() => {});
    } else {
      const result = await storage.useAuthState(phoneNumber);
      state = result.state;
      saveCreds = result.saveCreds;
    }
  } catch (err) {
    isConnecting.delete(phoneNumber);
    console.error(`[TRACE] bot.auth.failed phone=${phoneNumber} error=${err.message} stack=${err.stack || '<none>'}`);
    throw err;
  }
  await refreshWaIp();
  try {
    cachedWaVersion = (await fetchLatestWaWebVersion()).version;
  } catch (err) {
    console.warn(`[NET] version fetch failed, using cached: ${err.message}`);
    if (!cachedWaVersion) {
      isConnecting.delete(phoneNumber);
      console.error(`[TRACE] bot.version.failed phone=${phoneNumber} error=${err.message} stack=${err.stack || '<none>'}`);
      throw err;
    }
  }

  const runtimeBrowser = process.env.CYPHER_RUNTIME_BROWSER || 'android';
  const botBrowser = normalizedType === 'business'
    ? Browsers.androidBusiness('14')
    : runtimeBrowser === 'android'
      ? Browsers.android('14')
      : Browsers.macOS('Desktop');
  const identityLabel = normalizedType === 'business'
    ? 'SMB_ANDROID/ANDROID_PHONE/CHROME webInfo=true'
    : runtimeBrowser === 'android'
      ? 'ANDROID/ANDROID_PHONE/CHROME webInfo=false'
      : 'WEB/MACOS/DESKTOP webInfo=false';
  console.log('[TRACE] bot.identity phone=' + phoneNumber + ' accountType=' + normalizedType + ' expected=' + identityLabel + ' browser=' + JSON.stringify(botBrowser));
  const pollStore = new Map();
  let conn;
  try {
    conn = makeWASocket({
      version: cachedWaVersion,
      auth: state,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: false,
      browser: botBrowser,
      agent: waAgent,
      connectTimeoutMs: 60000,
      defaultQueryTimeoutMs: 60000,
      keepAliveIntervalMs: 15000,
      shouldIgnoreViewOnce: false,
      syncFullHistory: true,
      shouldSyncHistoryMessage: ({ syncType }) => ALLOWED_HISTORY_SYNC_TYPES.has(syncType),
      getMessage: async (key) => pollStore.get(key?.id)?.message
    });
  } catch (err) {
    isConnecting.delete(phoneNumber);
    console.error(`[TRACE] bot.socket.failed phone=${phoneNumber} error=${err.message} stack=${err.stack || '<none>'}`);
    throw err;
  }

  conn.pollStore = pollStore;
  conn.isOpen = false;
  conn.createdAt = Date.now();
  connections.set(phoneNumber, conn);
  const previousState = sessions.get(phoneNumber);
  const sessionState = createSessionState(phoneNumber);
  if (previousState?.contactStore) {
    sessionState.contactStore = previousState.contactStore;
    sessionState.contactStoreReady = true;
    previousState.contactStore = null;
    console.log(`[CONTACTS] store.carry phone=${phoneNumber}`);
  }
  sessions.set(phoneNumber, sessionState);
  conn.state = sessionState;
  conn.health = {
    connectedAt: 0,
    lastFrameAt: 0,
    lastMessageFrameAt: 0,
    lastNotifyAt: 0,
    lastUpsertAt: 0,
    lastCommandAt: 0,
    lastHealthLogAt: 0,
    pendingFrames: new Map(),
    closedSessionBaseline: signalHealth.closedSessionCount,
    staleSince: 0,
    staleReason: '',
    staleChecks: 0,
    needsRepair: false,
    recovering: false,
    lastHealthNotifyAt: 0,
    healthNotifyIds: new Set(),
  };
  if (conn.ws?.on) {
    const frameTags = new Set(['message', 'receipt', 'ib', 'iq', 'presence', 'success', 'failure', 'call', 'ack', 'stream:error']);
    conn.ws.on('frame', (frame) => {
      try {
        if (frame instanceof Uint8Array) return;
        const tag = frame?.tag || 'unknown';
        if (!frameTags.has(tag)) return;
        const attrs = frame?.attrs || {};
        const now = Date.now();
        conn.isOpen = true;
        conn.health.lastFrameAt = now;
        if (tag === 'message') {
          conn.health.lastMessageFrameAt = now;
          const frameTs = Number(attrs.t || 0) * 1000;
          const frameAge = frameTs ? now - frameTs : null;
          if (attrs.id && (!frameTs || frameAge <= HEALTH_FRAME_MAX_AGE_MS)) {
            conn.health.pendingFrames.set(attrs.id, {
              at: now,
              from: attrs.from || '',
              participant: attrs.participant || '',
              frameAge,
            });
            if (conn.health.pendingFrames.size > 200) {
              conn.health.pendingFrames.delete(conn.health.pendingFrames.keys().next().value);
            }
            console.log(`[HEALTH] frame.pending id=${attrs.id} from=${attrs.from || ''} participant=${attrs.participant || ''} frameAge=${frameAge === null ? 'unknown' : frameAge + 'ms'} pending=${conn.health.pendingFrames.size}`);
          }
        }
        const childTags = (frame?.content || []).map?.(c => c?.tag).filter(Boolean).join('|') || '';
        console.log(`[FRAME] tag=${tag} from=${attrs.from || ''} type=${attrs.type || ''} id=${attrs.id || ''} t=${attrs.t || ''} class=${attrs.class || ''} error=${attrs.error || ''} participant=${attrs.participant || ''} recipient=${attrs.recipient || ''} childTags=${childTags}`);
        if ((tag === 'receipt' || tag === 'ack') && (attrs.from === 'status@broadcast' || attrs.to === 'status@broadcast')) {
          console.log(`[STATUS-ACK] tag=${tag} from=${attrs.from || ''} to=${attrs.to || ''} type=${attrs.type || ''} id=${attrs.id || ''} error=${attrs.error || ''} participant=${attrs.participant || ''} class=${attrs.class || ''} childTags=${childTags}`);
          if (tag === 'ack' && attrs.id) {
            const payload = statusAckFromAttrs(attrs);
            const waiter = conn._statusAckWaiters?.get(attrs.id);
            if (waiter) {
              waiter(payload);
            } else {
              conn._statusAckHistory ||= new Map();
              conn._statusAckHistory.set(attrs.id, payload);
              if (conn._statusAckHistory.size > 50) {
                conn._statusAckHistory.delete(conn._statusAckHistory.keys().next().value);
              }
            }
          }
        }
      } catch (err) {
        console.log(`[FRAME] log failed reason=${err.message}`);
      }
    });
  }
  await loadSessionData(sessionState).catch(err => console.error('[DATA] loadSessionData failed:', err.message));
  let isConnected = false;
  const ownerNumber = phoneNumber.replace(/\D/g, '');
  const syncCounters = { lagSum: 0, lagMax: 0 };
  const syncStatsTimer = setInterval(() => {
    const types = Object.keys(syncCounters).filter(k => k !== 'lagSum' && k !== 'lagMax');
    const total = types.reduce((sum, k) => sum + syncCounters[k], 0);
    if (!total) return;
    const avgLag = Math.round(syncCounters.lagSum / total);
    console.log(`[SYNC] 10s upserts=${total} ${types.map(k => k + '=' + syncCounters[k]).join(' ')} avgLag=${avgLag}ms maxLag=${syncCounters.lagMax}ms`);
    for (const k of types) delete syncCounters[k];
    syncCounters.lagSum = 0;
    syncCounters.lagMax = 0;
  }, 10000);
  syncStatsTimer.unref?.();
  conn._syncStatsTimer = syncStatsTimer;

  const healthTimer = setInterval(() => {
    const h = conn.health;
    if (!h || h.recovering) return;
    const now = Date.now();
    if (conn.isOpen || conn.ws?.readyState === 1) {
      const lastActivity = Math.max(h.connectedAt || 0, h.lastFrameAt || 0, h.lastUpsertAt || 0, conn.createdAt || 0);
      if (lastActivity && now - lastActivity > HEALTH_SOCKET_SILENCE_MS) {
        conn.isOpen = false;
        h.recovering = true;
        console.error(`[HEALTH] socket.silent phone=${phoneNumber} silentMs=${now - lastActivity} lastFrameAge=${healthAge(h.lastFrameAt, now)}ms lastUpsertAge=${healthAge(h.lastUpsertAt, now)}ms — forcing reconnect`);
        (async () => {
          try {
            await cleanupSocket(conn);
            connections.delete(phoneNumber);
            isConnecting.delete(phoneNumber);
            scheduleReconnect(phoneNumber, socket, normalizedType, true);
          } catch (err) {
            console.error(`[HEALTH] socket.silent.recover.failed phone=${phoneNumber} error=${err.message}`);
          }
        })();
        return;
      }
    }
    for (const [id, rec] of h.pendingFrames) {
      if (now - rec.at > HEALTH_FRAME_MAX_AGE_MS) h.pendingFrames.delete(id);
    }
    const overdue = [...h.pendingFrames.entries()]
      .filter(([, rec]) => now - rec.at >= HEALTH_STALL_MS)
      .slice(0, 10);
    const closedDelta = Math.max(0, signalHealth.closedSessionCount - (h.closedSessionBaseline || 0));
    const shouldLog = overdue.length || h.needsRepair || now - h.lastHealthLogAt >= HEALTH_LOG_INTERVAL_MS;
    if (shouldLog) {
      h.lastHealthLogAt = now;
      console.log(`[HEALTH] phone=${phoneNumber} state=${h.needsRepair ? 'repair' : h.staleSince ? 'stale' : 'active'} connectedAge=${healthAge(h.connectedAt, now)}ms lastFrameAge=${healthAge(h.lastFrameAt, now)}ms lastMessageFrameAge=${healthAge(h.lastMessageFrameAt, now)}ms lastNotifyAge=${healthAge(h.lastNotifyAt, now)}ms lastCommandAge=${healthAge(h.lastCommandAt, now)}ms pending=${h.pendingFrames.size} closedSession=${closedDelta} staleReason=${h.staleReason || 'none'}`);
    }
    if (!overdue.length) {
      if (h.staleSince && !h.needsRepair) {
        console.log(`[HEALTH] pipeline.recovered phone=${phoneNumber} after=${now - h.staleSince}ms`);
        h.staleChecks = 0;
        h.staleSince = 0;
        h.staleReason = '';
      }
      return;
    }
    h.staleChecks++;
    h.staleSince ||= overdue[0][1].at;
    h.staleReason = 'message-frame-without-upsert';
    console.error(`[HEALTH] pipeline.stalled phone=${phoneNumber} overdue=${overdue.length} ids=${overdue.map(([id, rec]) => id + '@' + (now - rec.at) + 'ms').join(',')} lastNotifyAge=${healthAge(h.lastNotifyAt, now)}ms closedSession=${closedDelta}`);
    if (h.staleChecks >= 2) {
      recoverStaleSession(conn, phoneNumber, socket, normalizedType, h.staleReason)
        .catch((err) => console.error(`[HEALTH] recovery.failed phone=${phoneNumber} error=${err.message}`));
    }
  }, HEALTH_SAMPLE_MS);
  healthTimer.unref?.();
  conn._healthTimer = healthTimer;

  conn.ev.on('messaging-history.status', (status) => {
    console.log('[SYNC] status=' + JSON.stringify(status));
  });

  conn.ev.on('messaging-history.set', async (history) => {
    console.log('[SYNC] set syncType=' + history.syncType + ' chunkOrder=' + history.chunkOrder + ' chats=' + (history.chats?.length || 0) + ' contacts=' + (history.contacts?.length || 0) + ' messages=' + (history.messages?.length || 0) + ' isLatest=' + history.isLatest);
    const addedContacts = ingestKnownContacts(conn.state, history.contacts, 'history');
    if (addedContacts) scheduleContactSave(conn.state);
    let syncedReactions = 0;
    for (const msg of history.messages || []) {
      try {
        syncedReactions += await ingestStoredReactions(conn, msg);
      } catch (err) {
        console.log(`[REACT] stored sync ingest failed: ${err.message}`);
      }
    }
    if (syncedReactions) console.log(`[REACT] stored sync reactions=${syncedReactions}`);
  });

  conn.ev.on('contacts.upsert', (contacts) => {
    const added = ingestKnownContacts(conn.state, contacts, 'upsert');
    if (added) scheduleContactSave(conn.state);
  });

  conn.ev.on('contacts.update', (contacts) => {
    const added = ingestKnownContacts(conn.state, contacts, 'update');
    if (added) scheduleContactSave(conn.state);
  });

  conn.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect } = update;

    if (connection === 'close') {
      const reason = new Boom(lastDisconnect?.error)?.output?.statusCode;
          conn.isOpen = false;
          console.log(`[CONN] closed reason=${reason} err=${lastDisconnect?.error?.message || ''}`);
          console.log('[TRACE] bot.close phone=' + phoneNumber + ' reason=' + reason + ' registered=' + !!conn.authState?.creds?.registered + ' me=' + (conn.authState?.creds?.me?.id || 'none'));
          clearInterval(syncStatsTimer);
          if (socket) socket.emit('disconnected', 'WhatsApp session disconnected. Reconnecting...');
      isConnected = false;
      if (conn._welcomeTimeout) { clearTimeout(conn._welcomeTimeout); conn._welcomeTimeout = null; }
      await cleanupSocket(conn);
      connections.delete(phoneNumber);
      isConnecting.delete(phoneNumber);
      if (reconnectTimers.has(phoneNumber)) {
        clearTimeout(reconnectTimers.get(phoneNumber));
        reconnectTimers.delete(phoneNumber);
      }
      consecutive428.delete(phoneNumber);
      if (reason === DisconnectReason.connectionReplaced) {
        console.log(`[CONN] ${phoneNumber} connectionReplaced — stepping aside, session stays in shared storage`);
        reconnectAttempts.delete(phoneNumber);
        return;
      }
      const transient = reason === 408 || reason === 428 || reason === 503;
      if (transient) {
        console.log(`[CONN] ${phoneNumber} ${reason} — transient stream error, reconnecting`);
        // Do not purge the session — 408/503 are temporary network issues
      }
      if (reason === 515) lastStream515At.set(phoneNumber, Date.now());
      if (reason === DisconnectReason.loggedOut) {
        const recent515 = Date.now() - (lastStream515At.get(phoneNumber) || 0) < 30000;
        const errMsg = String(lastDisconnect?.error?.message || '');
        const registered = !!conn.authState?.creds?.registered;
        const isConflict = /conflict/i.test(errMsg);
        const isStream401 = registered && /Connection Failure|conflict|Stream Errored/i.test(errMsg);
        if (isConflict || isStream401) console.log(`[CONN] stream-level 401 — keeping session, reconnecting`);
        if (recent515 || isConflict || isStream401) {
          scheduleReconnect(phoneNumber, socket, normalizedType, true);
        } else {
          console.log(`[CONN] loggedOut, purging session`);
          if (socket) socket.emit('logged-out', 'Logged out');
          await deleteAuthFolder(phoneNumber);
          closeContactStore(sessions.get(phoneNumber), 'logout');
          sessions.delete(phoneNumber);
          reconnectAttempts.delete(phoneNumber);
        }
      } else {
        scheduleReconnect(phoneNumber, socket, normalizedType, transient);
      }
    }

    if (connection === 'open') {
      conn.isOpen = true;
      console.log('[TRACE] bot.open phone=' + phoneNumber + ' user=' + (conn.user?.id || 'none') + ' lid=' + (conn.user?.lid || 'none') + ' platform=' + (conn.authState?.creds?.platform || 'none'));
      isConnected = true;
      if (socket) socket.emit('connected', 'Connected');
      reconnectAttempts.delete(phoneNumber);
      isConnecting.delete(phoneNumber);
      lastConnectedAt.set(phoneNumber, Date.now());
      if (conn.health) {
        conn.health.connectedAt = Date.now();
        conn.health.lastHealthLogAt = 0;
      }
      if (conn.user?.lid) {
        const lidNorm = normalizeJid(conn.user.lid);
        setLidMapping(conn.state, lidNorm, ownerNumber);
      }
      // Debug: log ws events
      if (conn.ws && !conn.ws._dbgAttached) {
        conn.ws._dbgAttached = true;
      }
      consecutive428.delete(phoneNumber);
      if (reconnectTimers.has(phoneNumber)) {
        clearTimeout(reconnectTimers.get(phoneNumber));
        reconnectTimers.delete(phoneNumber);
      }
      if (socket && !connectedNumbers.has(phoneNumber)) {
        conn._welcomeTimeout = setTimeout(async () => {
          if (connections.get(phoneNumber) === conn && !connectedNumbers.has(phoneNumber)) {
            try {
              await conn.sendMessage(phoneNumber + '@s.whatsapp.net', {
                image: { url: CYPHER_MD_LOGO },
                caption: `WELCOME TO CYPHER MD\nTHE BOT THAT MAKES A DIFFERENCE\n\nTo see all commands use .menu.\nTo fully understand each command's usage use .help.`
              });
              connectedNumbers.add(phoneNumber);
            } catch (_) {}
          }
          conn._welcomeTimeout = null;
        }, 10000);
      }
      console.log(`[CONN] ✅ ${phoneNumber} ready — listening for commands`);
      startAutoUpdateStatusScheduler(conn);
      scheduleInfoAutoJoin(conn, phoneNumber);
      scheduleContactRefresh(conn, conn.state, 'auto', CONTACT_REFRESH_AUTO_DELAY_MS);
      conn.sendPresenceUpdate('available').catch((err) => {
        console.log(`[CONN] presence update failed reason=${err.message}`);
      });
    }
  });

  conn.ev.on('creds.update', async () => {
    await saveCreds();
    console.log('[TRACE] bot.creds phone=' + phoneNumber + ' registered=' + !!conn.authState?.creds?.registered + ' me=' + (conn.authState?.creds?.me?.id || 'none') + ' platform=' + (conn.authState?.creds?.platform || 'none'));
  });

  conn.ev.on('messages.reaction', async (reactions = []) => {
    for (const item of reactions) {
      try {
        const key = item?.key || {};
        const reaction = item?.reaction || {};
        if (conn.health?.pendingFrames) {
          if (key.id) conn.health.pendingFrames.delete(key.id);
          if (reaction.key?.id) conn.health.pendingFrames.delete(reaction.key.id);
        }
        const groupJid = key.remoteJid || reaction.key?.remoteJid;
        const messageId = key.id || reaction.key?.id;
        const reactorRaw = reaction.key?.participantAlt || reaction.key?.remoteJidAlt || reaction.key?.participant || reaction.key?.remoteJid;
        await rememberReaction(conn, groupJid, messageId, reactorRaw, reaction.text || '', 'live');
      } catch (err) {
        console.log(`[REACT] handler failed: ${err.message}`);
      }
    }
  });

  // Message handler

  conn.ev.on('messages.update', async (updates) => {
    const store = conn.pollStore || new Map();
    const meId = jidNormalizedUser(conn.user?.id || conn.user?.lid || '');
    for (const update of updates || []) {
      const pollUpdates = update?.update?.pollUpdates || [];
      console.log(`[POLL] update id=${update?.key?.id || 'none'} keys=${Object.keys(update?.update || {}).join(',')} pollUpdates=${pollUpdates.length}`);
      if (!pollUpdates.length) continue;
      const key = update.key || {};
      const id = pollKeyId(key);
      if (!id) continue;
      const stored = store.get(id) || { key, message: {}, pollUpdates: [] };
      if (!stored.key) stored.key = key;
      for (const pollUpdate of pollUpdates) updateMessageWithPollUpdate(stored, pollUpdate);
      store.set(id, stored);
      const creation = pollCreation(stored.message);
      const isDonePoll = String(creation?.name || '').toLowerCase() === 'done' &&
        (creation?.options || []).some(option => String(option.optionName || '').toLowerCase() === 'done');
      if (!isDonePoll) continue;
      const chatJid = key.remoteJid || stored.key?.remoteJid || '';
      if (!chatJid) continue;
      for (const pollUpdate of pollUpdates) {
        const userJid = getKeyAuthor(pollUpdate.pollUpdateMessageKey, meId);
        const selected = selectedCommandsForUser(store, userJid, meId);
        await sendCommandHelp(conn, chatJid, selected);
      }
    }
  });

  conn.ev.on('messages.upsert', async ({ messages, type }) => {

    const _s = conn.state;
    const health = conn.health;
    if (health) {
      const now = Date.now();
      health.lastUpsertAt = now;
      for (const incoming of messages || []) {
        if (incoming?.key?.id) health.pendingFrames.delete(incoming.key.id);
      }
      if (type === 'notify') {
        health.lastNotifyAt = now;
        const hasRealInbound = (messages || []).some((incoming) => {
          const id = incoming?.key?.id;
          return id && !incoming.key.fromMe && !health.healthNotifyIds.has(id);
        });
        if (hasRealInbound) {
          finishHealthProbe(conn, 'inbound');
          if (health.staleSince || health.needsRepair) {
            console.log(`[HEALTH] notify.recovered phone=${phoneNumber} previousReason=${health.staleReason || 'none'}`);
          }
          health.staleChecks = 0;
          health.staleSince = 0;
          health.staleReason = '';
          health.needsRepair = false;
          healthRecoveryAt.delete(phoneNumber);
        }
      }
    }

    for (const statusMsg of messages || []) {
      try {
        await processAutoStatus(conn, _s, statusMsg, type);
      } catch (err) {
        logStatus('handler-failed', {
          id: statusMsg?.key?.id || 'none',
          error: errText(err)
        });
      }
    }

    const msg = messages[0];

    if (!msg?.key) return;

    const recvLag = Date.now() - Number(msg.messageTimestamp) * 1000;

    syncCounters[type] = (syncCounters[type] || 0) + messages.length;

    syncCounters.lagSum += recvLag * messages.length;

    syncCounters.lagMax = Math.max(syncCounters.lagMax, recvLag);

    console.log(`[MSG] type=${type} id=${msg.key.id} from=${msg.key.remoteJid} fromMe=${msg.key.fromMe} recvLag=${recvLag}ms`);

    if (msg.key.remoteJid === 'status@broadcast') return;

    for (const savedMsg of messages) {

      ingestStoredReactions(conn, savedMsg).catch(err => console.log(`[REACT] stored upsert ingest failed: ${err.message}`));

    }

    for (const pollMsg of messages || []) {
      try {
        await handlePollUpdateMessage(conn, pollStore, pollMsg);
      } catch (err) {
        console.error(`[POLL] manual update failed: ${err.message}`);
      }
    }

    // -- Fast path: owner commands (no checks) --

    const normalizedContent = normalizeMessageContent(msg.message);
    if (normalizedContent?.pollUpdateMessage) {
      console.log(`[POLL] upsert-poll-update id=${msg.key?.id || 'none'} creationId=${normalizedContent.pollUpdateMessage.pollCreationMessageKey?.id || 'none'} voteKeys=${Object.keys(normalizedContent.pollUpdateMessage.vote || {}).join(',')} payloadLength=${normalizedContent.pollUpdateMessage.vote?.encPayload?.length || 0}`);
    }
    const vvInnerForCache = getViewOnceInner(msg.message);
    const vvInline = hasInlineViewOnce(msg.message);
    const vvMedia = getViewOnceMedia(msg.message);
    if (vvInnerForCache || vvInline || msg.key?.isViewOnce) {
      const vvShape = vvInnerForCache ? 'wrapper' : vvInline ? 'inline' : 'marker';
      const hasUsableMedia = !!(vvMedia && (vvMedia.url || vvMedia.directPath));
      console.log(`[VV] upsert id=${msg.key.id} fromMe=${!!msg.key.fromMe} isViewOnce=${!!msg.key.isViewOnce} shape=${vvShape} stubType=${msg.messageStubType || 'none'} stubParams=${JSON.stringify(msg.messageStubParameters || [])} mediaKeys=${Object.keys(vvMedia || {}).join(',')} url=${!!vvMedia?.url} directPath=${!!vvMedia?.directPath}`);
      if (!hasUsableMedia) {
        console.log(`[VV] unavailable id=${msg.key.id} shape=${vvShape} reason=server-withheld-or-stub`);
      }
      if (hasUsableMedia) {
        _s.viewOnceCache.set(msg.key.id, msg);
        if (_s.viewOnceCache.size > 1000) _s.viewOnceCache.delete(_s.viewOnceCache.keys().next().value);
        console.log(`[VV] cached full message id=${msg.key.id} shape=${vvShape}`);
        void persistViewOnce(conn, _s, msg);
      }
    }
    const body = normalizedContent?.conversation
      || normalizedContent?.extendedTextMessage?.text
      || normalizedContent?.imageMessage?.caption
      || normalizedContent?.videoMessage?.caption
      || '';
    if (body.startsWith('.')) {
      const from = msg.key.remoteJid;
      const isGroup = from.endsWith('@g.us');
      const sender = isGroup ? (msg.key.participant || msg.participant || from) : from;
      const senderNorm = normalizeJid(sender);
      const isOwner = (msg.key.fromMe) || (senderNorm === ownerNumber);
      if (isOwner) {
        const args = body.slice(1).trim().split(/\s+/).filter(a => a.length);
        const rawCmd = args.shift().toLowerCase();
        const cmdName = aliasMap.get(rawCmd);
        if (cmdName) {
          if (isGroup) addGroupIfNew(conn.state, from);
          const botJid = conn.user?.id || conn.user?.lid || '';
          let groupMeta = null;
          let isUserAdmin = false;
          let isBotAdmin = false;
          if (isGroup && commands[cmdName]?.groupAdminRequired) {
            try {
              groupMeta = await getGroupMeta(conn, from);
              const botPn = conn.user?.id || '';
              const botLid = conn.user?.lid || null;
              const checkAdmin = (p) => {
                if (!p.admin) return false;
                return areJidsSameUser(p.id, botPn) || (botLid && areJidsSameUser(p.id, botLid));
              };
              isBotAdmin = groupMeta.participants.some(checkAdmin);
              isUserAdmin = groupMeta.participants.some(p => p.admin && areJidsSameUser(p.id, sender));
            } catch (err) {
              console.error(`[CMD] Permission check failed:`, err.message);
              await conn.sendMessage(from, { text: '❌ Could not verify permissions.' });
              return;
            }
          }
          const _cmdT0 = Date.now();
          await executeCommand(conn, from, cmdName, args, msg, sender, groupMeta, isUserAdmin, botJid);
          console.log(`[CMD] "${cmdName}" finished in ${Date.now() - _cmdT0}ms`);
          return;
        }
        console.log(`[CMD] Unknown command "${rawCmd}"`);
        return;
      }
    }

    // ── ??? reveal view-once to owner DM ──
    if (body === '???') {
      const from = msg.key.remoteJid;
      const isGroup = from.endsWith('@g.us');
      const sender = isGroup ? (msg.key.participant || msg.participant || from) : from;
      const ownerJid = ownerNumber + '@s.whatsapp.net';
      if ((msg.key.fromMe) || (normalizeJid(sender) === ownerNumber)) {
        const ctx = getCommandContextInfo(msg.message);
        if (ctx?.stanzaId && ctx?.quotedMessage) {
          const quotedRaw = ctx.quotedMessage || {};
          const quotedInner = getViewOnceInner(quotedRaw);
          const quoted = quotedInner || quotedRaw;
        const fullVv = conn.state.viewOnceCache.get(ctx.stanzaId);
          const mediaSource = normalizeMessageContent(fullVv?.message) || quoted;
          const mediaMsg = getViewOnceMedia(mediaSource) || getViewOnceMedia(quoted);
          console.log(`[???] quoted id=${ctx.stanzaId} fullCached=${!!fullVv} wrapper=${!!quotedInner} inlineVv=${hasInlineViewOnce(quotedRaw)} media=${mediaMsg?.url || mediaMsg?.directPath ? 'url' : mediaMsg ? 'no-url' : 'none'} mediaKeys=${Object.keys(mediaMsg || {}).join(',')} keyBytes=${mediaMsg?.mediaKey?.length || 0}`);
          const savedVv = getSavedViewOnce(conn.state, ctx.stanzaId);
          if (savedVv && !(mediaMsg?.url || mediaMsg?.directPath)) {
            await sendSavedViewOnce(conn, ownerJid, savedVv);
            console.log(`[???] served.saved id=${ctx.stanzaId} type=${savedVv.type} bytes=${savedVv.size}`);
            return;
          }
          if (mediaMsg) {
            const quotedMsg = {
              key: { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant, fromMe: false },
              message: ctx.quotedMessage
            };
            const rvoSource = fullVv || quotedMsg;
            try {
              await conn.rvo(rvoSource, ownerJid);
              console.log('[???] rvo OK');
            } catch (rvoErr) {
              console.error('[???] rvo failed:', rvoErr.message);
              try {
                const buffer = await downloadMediaMessage(rvoSource, 'buffer', {}, {
                  logger: pino({ level: 'silent' }),
                  reuploadRequest: conn.updateMediaMessage
                });
                if (!buffer) throw new Error('Download failed.');
                if (mediaSource.imageMessage || quoted.imageMessage) {
                  await conn.sendMessage(ownerJid, { image: buffer, caption: '📸 View-once revealed!' });
                } else if (mediaSource.videoMessage || quoted.videoMessage) {
                  await conn.sendMessage(ownerJid, { video: buffer, caption: '🎬 View-once revealed!' });
                } else if (mediaSource.audioMessage || quoted.audioMessage) {
                  await conn.sendMessage(ownerJid, { audio: buffer, mimetype: 'audio/ogg' });
                }
              } catch (e) {
                console.error('[???] download failed:', e.message);
              }
            }
            return;
          }
          await conn.sendMessage(from, { text: '?' }, {
            quoted: { key: { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant, fromMe: false }, message: { conversation: '' } }
          });
          const replyTarget = isGroup ? (ctx.participant || from) : from;
          const pendingKey = `${from}|${normalizeJid(replyTarget)}`;
          pendingReveals.add(ctx.stanzaId);
          pendingReveals.add(pendingKey);
          console.log(`[???] "?" sent for stub, waiting for re-send stanza=${ctx.stanzaId} key=${pendingKey}`);
        }
        return;
      }
    }

    // ── "?" quotes: just pass through — the re-sent VV is caught below ──
    if (msg.key?.fromMe && body === '?') {
      console.log('[VV] "?" sent, waiting for re-sent VV from target');
      return;
    }

    // ── View-once re-send interception (handles "???") ──
    const resendRemoteJid = msg.key?.remoteJid || '';
    const resendIsGroup = resendRemoteJid.endsWith('@g.us');
    const resendSender = resendIsGroup ? (msg.key.participant || msg.participant || resendRemoteJid) : resendRemoteJid;
    const resendKey = `${resendRemoteJid}|${normalizeJid(resendSender)}`;
    const pendingById = pendingReveals.has(msg.key.id);
    const pendingByKey = pendingReveals.has(resendKey);
    const hasContent = !!(getViewOnceInner(msg.message) || hasInlineViewOnce(msg.message));
    if (msg?.key && !msg.key.fromMe && hasContent && (pendingById || pendingByKey)) {
      pendingReveals.delete(msg.key.id);
      pendingReveals.delete(resendKey);
      const remoteJid = msg.key.remoteJid;
      console.log('[VV] re-send for key=%s pendingById=%s pendingByKey=%s inlineVv=%s wrapper=%s keyBytes=%s', msg.key.id, pendingById, pendingByKey, hasInlineViewOnce(msg.message), !!getViewOnceInner(msg.message), getViewOnceMedia(msg.message)?.mediaKey?.length || 0);
      const ownerJid = ownerNumber + '@s.whatsapp.net';
      try {
        await conn.rvo(msg, ownerJid);
        console.log('[???] rvo OK');
      } catch (rvoErr) {
        console.log('[???] rvo fallback');
        try {
          const mediaSource = getViewOnceInner(msg.message) || msg.message;
          const buffer = await downloadMediaMessage(msg, 'buffer', {}, {
            logger: pino({ level: 'silent' }),
            reuploadRequest: conn.updateMediaMessage
          });
          if (buffer && mediaSource?.imageMessage) await conn.sendMessage(ownerJid, { image: buffer, caption: '📸 View-once revealed!' });
          else if (buffer && mediaSource?.videoMessage) await conn.sendMessage(ownerJid, { video: buffer, caption: '🎬 View-once revealed!' });
          else if (buffer && mediaSource?.audioMessage) await conn.sendMessage(ownerJid, { audio: buffer, mimetype: 'audio/ogg' });
        } catch (e) {
          console.error('[???] fallback download failed:', e.message);
        }
      }
      return;
    }

    // Non-owner: protocol messages (delete detection)
    const proto = msg?.message?.protocolMessage;
    if (proto?.type === 0) {
      const revokedKey = proto.key;
      const stored = _s.messageStore.get(revokedKey.id);
      if (stored) {
        if (stored.isViewOnce && _s.monitorVvForwarded?.has(revokedKey.id)) {
          console.log(`[MON] delete.forward.skipped id=${revokedKey.id} reason=already-forwarded`);
          _s.messageStore.delete(revokedKey.id);
          return;
        }
        const botJid = conn.user?.id?.split(':')[0] + '@s.whatsapp.net';
        const caption = `🔍 Deleted from ${stored.displayNumber || stored.fromJid.split('@')[0]}: ${stored.content}`;
        if (!stored.mediaBuffer && _s.viewOnceCache.has(revokedKey.id)) {
          const cached = _s.viewOnceCache.get(revokedKey.id);
          const temp = { ...stored };
          await bufferMonitoredMedia(conn, cached, temp);
          if (temp.mediaBuffer) {
            stored.mediaBuffer = temp.mediaBuffer;
            stored.mediaType = temp.mediaType;
            stored.mimetype = temp.mimetype;
            stored.fileName = temp.fileName;
          }
        }
        const finalCaption = stored.isViewOnce
          ? `👁️ Deleted view-once from ${stored.displayNumber || stored.fromJid.split('@')[0]}: ${stored.content}`
          : caption;
        const sourceLabel = stored.displayNumber || stored.fromJid.split('@')[0];
        const base = stored.content || (stored.mediaType ? `[${stored.mediaType}]` : '[media]');
        const orderedCaption = `${base}\n\n${stored.isViewOnce ? '👁️ Deleted view-once from' : '🔍 Deleted from'} ${sourceLabel}`;
        try {
          await sendMonitoredMedia(conn, botJid, stored, orderedCaption);
        } catch (err) {
          console.log(`[MON] delete.forward.failed id=${revokedKey.id} error=${err.message}`);
        }
        _s.messageStore.delete(revokedKey.id);
      }
      return;
    }

    // Dedup
    if (!msg?.message) return;
    if (_s.processedMessages.has(msg.key.id)) { return; }
    _s.processedMessages.add(msg.key.id);

    const from = msg.key.remoteJid;
    const isGroup = from.endsWith('@g.us');
    if (isGroup) addGroupIfNew(_s, from);
    const sender = isGroup ? (msg.key.participant || msg.participant || from) : from;
    // JIDS2 removed
    if (type !== 'notify') { return; }
    if (msg.key?.fromMe && !body.startsWith('.')) { return; }

    const botJid = conn.user?.id?.split(':')[0] + '@s.whatsapp.net';

    // ── AI auto-reply for targets and groups ──
    if (_s.groqApiKey && (_s.aiTargets.size || (_s.aiGroups.size && isGroup))) {
      const norm = normalizeJid(sender);
      let shouldAI = _s.aiTargets.has(norm) || (_s.lidToPhone.has(norm) && _s.aiTargets.has(_s.lidToPhone.get(norm)));
      if (!shouldAI && isGroup && _s.aiGroups.has(from)) {
        const ctx = msg.message?.extendedTextMessage?.contextInfo;
        const mentioned = ctx?.mentionedJid || [];
        const botNorm = normalizeJid(botJid);
        const botLid = conn.user?.lid ? normalizeJid(conn.user.lid) : null;
        shouldAI = mentioned.some(j => normalizeJid(j) === botNorm || (botLid && normalizeJid(j) === botLid)) || normalizeJid(ctx?.participant) === botNorm || (botLid && normalizeJid(ctx?.participant) === botLid);
      }
      if (!shouldAI && sender.endsWith('@lid') && !_s.lidToPhone.has(norm) && _s.aiTargets.size > 0) {
        try {
          const ids = await conn.findUserId(sender);
          if (ids?.phoneNumber) {
            const phoneNorm = normalizeJid(ids.phoneNumber);
            setLidMapping(_s, norm, phoneNorm);
            shouldAI = _s.aiTargets.has(phoneNorm);
            await saveSessionData(_s);
          }
        } catch (_) {}
      }
      if (shouldAI && body) {
        try {
          const convKey = isGroup ? `${from}:${sender}` : sender;
          const history = _s.aiConversations.get(convKey) || [];
          history.push({ role: 'user', content: body });
          if (history.length > 20) history.splice(0, history.length - 20);
          const messages = _s.aiSystemPrompt
            ? [{ role: 'system', content: _s.aiSystemPrompt }, ...history]
            : history;
          const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${_s.groqApiKey}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              model: 'llama-3.3-70b-versatile',
              messages
            })
          });
          const json = await res.json();
          const reply = json?.choices?.[0]?.message?.content || '(no response)';
          history.push({ role: 'assistant', content: reply });
          _s.aiConversations.set(convKey, history);
          await conn.sendMessage(from, { text: reply }, { quoted: msg });
        } catch (e) {
          console.error('[AI] error:', e.message);
          await conn.sendMessage(from, { text: '⚠️ AI error: ' + e.message }, { quoted: msg });
        }
      }
      if (shouldAI) return;
    }

    // Monitor deleted messages
    if (_s.monitoredNumbers.size) {
      let norm = normalizeJid(sender);
      let match = norm && _s.monitoredNumbers.has(norm);
      if (!match && norm) {
        const viaCache = _s.lidToPhone.has(norm) && _s.monitoredNumbers.has(_s.lidToPhone.get(norm));
        if (viaCache) match = true;
        if (!match && sender.endsWith('@lid')) {
          try {
            const [result] = await conn.onWhatsApp(norm);
            if (result?.exists && result.jid) {
              const resolved = normalizeJid(result.jid);
              if (resolved !== norm) {
                setLidMapping(_s, norm, resolved);
              }
              match = _s.monitoredNumbers.has(resolved) || _s.monitoredNumbers.has(norm);
              if (match && resolved !== norm) {
                _s.monitoredNumbers.add(resolved);
              }
            }
          } catch (_) {}
        }
      }
      if (match) {
        const displayNumber = _s.lidToPhone.get(norm) || norm;
        const mediaKind = monitorMediaKind(msg.message);
        const mediaNode = monitorMediaNode(msg.message);
        const isViewOnce = !!(getViewOnceInner(msg.message) || hasInlineViewOnce(msg.message));
        const storeEntry = {
          content: body || mediaNode?.caption || (mediaKind ? `[${mediaKind}]` : '[media]'),
          fromJid: from,
          displayNumber,
          timestamp: Date.now(),
          isViewOnce
        };
        if (mediaKind) await bufferMonitoredMedia(conn, msg, storeEntry);
        _s.messageStore.set(msg.key.id, storeEntry);
        if (_s.messageStore.size > 5000) _s.messageStore.delete(_s.messageStore.keys().next().value);
        // Auto-forward view-once content from monitored numbers immediately
        const vvRaw = getViewOnceInner(msg.message);
        const vvInlineMon = hasInlineViewOnce(msg.message);
        if ((vvRaw || vvInlineMon) && _s.monitorVvForwarded?.has(msg.key.id)) {
          console.log(`[MON] VV duplicate suppressed id=${msg.key.id}`);
        } else if (vvRaw || vvInlineMon) {
          markMonitorVvForwarded(_s, msg.key.id);
          const owner = ownerNumber + '@s.whatsapp.net';
          const vvCaption = getViewOnceMedia(msg.message)?.caption || '';
          console.log(`[MON] VV from monitored ${norm}, shape=${vvRaw ? 'wrapper' : 'inline'} keyBytes=${getViewOnceMedia(msg.message)?.mediaKey?.length || 0}, forwarding immediately`);
          try {
            await conn.sendMessage(owner, { text: `👁️ Monitored view-once from ${displayNumber}${vvCaption ? `\n${vvCaption}` : ''}` });
          } catch {}
          try {
            await conn.rvo(msg, owner);
            console.log('[MON] VV forwarded via rvo');
          } catch (e) {
            console.log('[MON] rvo failed, direct download', e.message);
            let delivered = false;
            try {
              const inner = vvRaw || msg.message;
              const buffer = await downloadMediaMessage(msg, 'buffer', {}, {
                logger: pino({ level: 'silent' }),
                reuploadRequest: conn.updateMediaMessage
              });
              delivered = !!buffer;
              if (buffer && inner?.imageMessage) await conn.sendMessage(owner, { image: buffer, caption: `👁️ VV from ${displayNumber}` });
              else if (buffer && inner?.videoMessage) await conn.sendMessage(owner, { video: buffer, caption: `👁️ VV from ${displayNumber}` });
              else if (buffer && inner?.audioMessage) await conn.sendMessage(owner, { audio: buffer, mimetype: 'audio/ogg' });
            } catch (e2) {
              delivered = false;
              console.log('[MON] VV download failed', e2.message);
            }
            if (!delivered) _s.monitorVvForwarded?.delete(msg.key.id);
          }
        }
      }
    }

    // Anti-link
    if (!msg.key?.fromMe && isGroup && _s.antilinkEnabled.has(from) && hasLink(body)) {
      if (normalizeJid(sender) === ownerNumber || groupMetaCache.get(from)?.metadata?.participants?.some(p => p.admin && areJidsSameUser(p.id, sender))) {
        return;
      }
      try {
        await conn.sendMessage(from, { delete: { remoteJid: from, id: msg.key.id, participant: msg.key.participant } });
        const key = `${from}:${sender}`;
        const count = (_s.antilinkWarnings.get(key) || 0) + 1;
        _s.antilinkWarnings.set(key, count);
        if (count >= LINK_WARN_LIMIT) {
          await conn.groupParticipantsUpdate(from, [sender], 'remove');
          await conn.sendMessage(from, { text: `🔨 Kicked @${sender.split('@')[0]} for links OTILO!`, mentions: [sender] });
          _s.antilinkWarnings.delete(key);
        } else {
          await conn.sendMessage(from, { text: `🚫 @${sender.split('@')[0]} no links! (${count}/${LINK_WARN_LIMIT})`, mentions: [sender] });
        }
      } catch (_) {}
      return;
    }

    // Anti-status
    if (isGroup && _s.antistatusEnabled.has(from) && msg.message?.groupStatusMentionMessage) {
      const today = new Date().toISOString().slice(0, 10);
      const statKey = `${from}:${sender}:${today}`;
      const count = (_s.antistatusCounts.get(statKey) || 0) + 1;
      _s.antistatusCounts.set(statKey, count);
      if (count >= 3) {
        try {
          await conn.groupParticipantsUpdate(from, [sender], 'remove');
          await conn.sendMessage(from, { text: `🔨 @${sender.split('@')[0]} kicked for tagging the group in status 3 times today OTILO!`, mentions: [sender] });
        } catch (_) {}
        _s.antistatusCounts.delete(statKey);
      } else {
        const left = 3 - count;
        await conn.sendMessage(from, { text: `🚫 @${sender.split('@')[0]} do not tag this group in your status! (${count}/3) — ${left} ${left === 1 ? 'mention' : 'mentions'} left today.`, mentions: [sender] });
      }
      await saveSessionData(_s);
      return;
    }

    // Anti-spam
    if (!msg.key?.fromMe && body && (!isGroup || _s.antispamEnabled.has(from)) && isSpamming(sender, _s)) {
      try {
        if (!isGroup) {
          await conn.blockUser(sender, 'block');
          await conn.sendMessage(botJid, { text: `⚠️ Blocked spammer: ${sender.split('@')[0]}` });
        } else {
          const spamKey = `${from}:${sender}:spam`;
          const count = (_s.antilinkWarnings.get(spamKey) || 0) + 1;
          _s.antilinkWarnings.set(spamKey, count);
          if (count >= LINK_WARN_LIMIT) {
            await conn.groupParticipantsUpdate(from, [sender], 'remove');
            await conn.sendMessage(from, { text: `🔨 Kicked @${sender.split('@')[0]} for spamming OTILO!`, mentions: [sender] });
            _s.antilinkWarnings.delete(spamKey);
          } else {
            await conn.sendMessage(from, { text: `🐢 @${sender.split('@')[0]} slow down!`, mentions: [sender] });
          }
        }
      } catch (_) {}
      return;
    }
  });

  // Group participants update
  conn.ev.on('group-participants.update', async (update) => {
    const { id, participants, action } = update;
    const _s = conn.state;
    const botJid = conn.user?.id?.split(':')[0] + '@s.whatsapp.net';
    const botIds = [conn.user?.id, conn.user?.lid, botJid].filter(Boolean);
    const isBotJid = (jid) => botIds.some(bot => bot === jid || areJidsSameUser(bot, jid));
    const participantJid = (entry) => {
      if (typeof entry === 'string') return entry;
      if (entry && typeof entry === 'object') {
        const value = entry.id || entry.jid || entry.phoneNumber || entry.lid || entry.user?.id;
        return value ? String(value) : '';
      }
      return entry ? String(entry) : '';
    };
    const rawParticipants = Array.isArray(participants) ? participants : participants ? [participants] : [];
    const participantList = rawParticipants.map(participantJid).filter(Boolean);
    const participantTypes = rawParticipants.map(p => typeof p).join(',') || 'none';
    const participantKeys = rawParticipants.map(p => p && typeof p === 'object' ? Object.keys(p).join('|') : '-').join(';') || 'none';
    console.log(`[GREET] event group=${id} action=${action} count=${rawParticipants.length} parsed=${participantList.length} types=${participantTypes} keys=${participantKeys}`);
    groupMetaCache.delete(id);
    addGroupIfNew(_s, id);
    if (action === 'remove' && participantList.some(isBotJid)) {
      removeGroup(_s, id);
      console.log(`[GREET] bot removed group=${id}`);
      return;
    }
    const kind = action === 'add' ? 'welcome' : action === 'remove' ? 'farewell' : null;
    if (!kind) return;
    const settings = getGreetingSettings(_s, id, kind);
    if (!settings.enabled) {
      console.log(`[GREET] skipped kind=${kind} group=${id} reason=off`);
      return;
    }
    let meta = null;
    try {
      meta = await getGroupMeta(conn, id);
    } catch (err) {
      console.error(`[GREET] meta failed group=${id} reason=${err.message} stack=${err.stack || '<none>'}`);
    }
    const ownerName = getGreetingOwnerName(conn, _s);
    const groupName = meta?.subject || id.split('@')[0] || 'this group';
    const memberCount = meta?.participants?.length || '?';
    for (const p of participantList) {
      if (isBotJid(p)) continue;
      const dedupeKey = `${id}|${kind}|${p}`;
      const now = Date.now();
      if ((recentGreetings.get(dedupeKey) || 0) > now - 15000) continue;
      recentGreetings.set(dedupeKey, now);
      if (recentGreetings.size > 2000) recentGreetings.delete(recentGreetings.keys().next().value);
      const digits = normalizeJid(p);
      const mention = `@${digits}`;
      const text = renderGreetingTemplate(settings.message, {
        'bot owner': ownerName,
        owner: ownerName,
        'new user': mention,
        'left member': mention,
        mention,
        user: mention,
        number: digits,
        group: groupName,
        count: memberCount
      });
      let ppUrl = null;
      const ppErrors = [];
      try {
        ppUrl = await conn.profilePictureUrl(p, 'image');
      } catch (err) {
        ppErrors.push(`direct=${err.message}`);
        try {
          const resolved = await resolveJid(p, conn);
          if (resolved && resolved !== p) ppUrl = await conn.profilePictureUrl(resolved, 'image');
        } catch (resolvedErr) {
          ppErrors.push(`resolved=${resolvedErr.message}`);
        }
      }
      if (!ppUrl) console.error(`[GREET] pp failed kind=${kind} group=${id} participant=${p} attempts=${ppErrors.join(' | ') || 'no-url'}`);
      try {
        if (ppUrl) {
          await conn.sendMessage(id, { image: { url: ppUrl }, caption: text, mentions: [p] });
        } else {
          await conn.sendMessage(id, { text, mentions: [p] });
        }
        console.log(`[GREET] kind=${kind} group=${id} participant=${p} groupName=${JSON.stringify(groupName)} count=${memberCount} image=${!!ppUrl}`);
      } catch (err) {
        console.error(`[GREET] failed kind=${kind} group=${id} participant=${p} reason=${err.message} stack=${err.stack || '<none>'}`);
      }
    }
  });
}

// ── Quick cache pruning (every 5 min) ──
setInterval(() => {
  const cutoff = Date.now() - 60000;
  const todayStr = new Date().toISOString().slice(0, 10);
  for (const [key, val] of groupMetaCache) {
    if (Date.now() - val.ts > GROUP_CACHE_TTL) groupMetaCache.delete(key);
  }
  const expire = Date.now() - 86400000;
  for (const [, s] of sessions) {
    for (const [key, val] of s.spamTracker) {
      const recent = val.filter(t => t > cutoff);
      if (recent.length) s.spamTracker.set(key, recent); else s.spamTracker.delete(key);
    }
    for (const [key, val] of s.messageStore) {
      if (val.timestamp < expire) s.messageStore.delete(key);
    }
    for (const [key] of s.antistatusCounts) {
      const date = key.split(':').pop();
      if (date < todayStr) s.antistatusCounts.delete(key);
    }
    // Prune aiConversations — keep last 20 per conversation key
    for (const [convKey, history] of s.aiConversations) {
      if (history.length > 20) s.aiConversations.set(convKey, history.slice(-20));
    }
    // Prune expired .play search pickers
    for (const [key, val] of s.playChoices) {
      if (Date.now() - val.ts > PLAY_CHOICE_TTL_MS) s.playChoices.delete(key);
    }
    // Prune per-connection processedMessages
    if (s.processedMessages.size > 2000) {
      const toDelete = [...s.processedMessages].slice(0, 1000);
      for (const id of toDelete) s.processedMessages.delete(id);
    }
  }
}, 300000);

function loadSlotNumbers() {
  const file = path.join(process.cwd(), 'allowed_numbers.json');
  try {
    if (!fs.existsSync(file)) return new Set();
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(data)) return new Set();
    const numbers = new Set();
    for (const entry of data) {
      const raw = typeof entry === 'string' ? entry : entry?.number;
      const digits = String(raw || '').replace(/\D/g, '');
      if (digits) numbers.add(digits);
    }
    return numbers;
  } catch (err) {
    console.warn(`[CLEANUP] slot.read.failed file=${file} error=${err.message}`);
    return new Set();
  }
}

async function forgetNumberData(phoneNumber) {
  const clean = String(phoneNumber || '').replace(/\D/g, '');
  if (!clean) return { ok: false, removed: [], failed: ['invalid-number'] };
  const removed = [];
  const failed = [];
  const dataDir = process.env.CYPHER_DATA_DIR || process.cwd();
  const viewOnceRoot = process.env.CYPHER_DATA_DIR
    ? path.join(process.env.CYPHER_DATA_DIR, 'viewonce_media')
    : path.join(__dirname, '..', 'viewonce_media');
  const rm = (target, label) => {
    try {
      if (!fs.existsSync(target)) return;
      fs.rmSync(target, { recursive: true, force: true });
      removed.push(label);
    } catch (err) {
      failed.push(`${label}: ${err.message}`);
    }
  };
  closeContactStore(sessions.get(clean), 'forget');
  sessions.delete(clean);
  try { await storage.deleteAuthSession(clean); removed.push('auth_storage'); }
  catch (err) { failed.push(`auth_storage: ${err.message}`); }
  rm(path.join(process.cwd(), 'auth_info', clean), 'auth_info');
  const contactDb = path.join(dataDir, `contacts_${clean}.db`);
  rm(contactDb, 'contacts_db');
  rm(contactDb + '-wal', 'contacts_db_wal');
  rm(contactDb + '-shm', 'contacts_db_shm');
  rm(path.join(viewOnceRoot, clean), 'viewonce_media');
  rm(path.join(AUTO_STATUS_MEDIA_ROOT, clean), 'status_media');
  rm(path.join(process.cwd(), `vv_data_${clean}.json`), 'vv_data');
  console.log(`[FORGET] phone=${clean} removed=${removed.join(',') || 'none'} failed=${failed.join('; ') || 'none'}`);
  return { ok: failed.length === 0, removed, failed };
}

// ── Deep stale cleanup (every 6 hours) ──
const STALE_FILE_DAYS = 3;
const STALE_FILE_MS = STALE_FILE_DAYS * 24 * 60 * 60 * 1000;
setInterval(async () => {
  const activeNumbers = new Set(connections.keys());
  const keepNumbers = new Set([...activeNumbers, ...loadSlotNumbers()]);

  // 1. Clean auth_info/ folders for numbers with no slot, older than 3 days
  const authDir = path.join(process.cwd(), 'auth_info');
  try {
    const entries = fs.readdirSync(authDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const num = entry.name;
      if (keepNumbers.has(num)) continue;
      const folderPath = path.join(authDir, num);
      const stat = fs.statSync(folderPath);
      if (Date.now() - stat.mtimeMs > STALE_FILE_MS) {
        fs.rmSync(folderPath, { recursive: true, force: true });
        console.log(`[CLEANUP] removed stale auth folder: ${num}`);
      }
    }
  } catch (_) {}

  // 2. Clean stale DB/Redis auth sessions for numbers not active or slotted
  try {
    await storage.cleanupStaleSessions([...keepNumbers]);
  } catch (err) {
    console.error(`[CLEANUP] DB session cleanup failed:`, err.message);
  }
}, 6 * 60 * 60 * 1000);

async function cancelFormerSession(phoneNumber) {
  const clean = String(phoneNumber || '').replace(/\D/g, '');
  if (!clean) return;
  const timer = reconnectTimers.get(clean);
  if (timer) clearTimeout(timer);
  reconnectTimers.delete(clean);
  isConnecting.delete(clean);
  reconnectAttempts.delete(clean);
  consecutive428.delete(clean);
  lastStream515At.delete(clean);
  lastConnectedAt.delete(clean);
  const conn = connections.get(clean);
  if (conn) {
    await revokePostedStatusesBeforeUnpair(clean).catch((err) => console.error(`[AUS] unpair.revoke.failed phone=${clean} error=${err.message}`));
    connections.delete(clean);
    await cleanupSocket(conn);
  }
  closeContactStore(sessions.get(clean), 'unpair');
  sessions.delete(clean);
  await deleteAuthFolder(clean);
  console.log(`[TRACE] session.cancelled phone=${clean}`);
}

async function shutdownConnections() {
  const entries = [...connections.entries()];
  connections.clear();
  isConnecting.clear();
  for (const [phoneNumber, conn] of entries) {
    console.log(`[SHUTDOWN] closing phone=${phoneNumber}`);
    try {
      await cleanupSocket(conn);
    } catch (err) {
      console.error(`[SHUTDOWN] close failed phone=${phoneNumber} error=${err.message}`);
    }
  }
  for (const state of sessions.values()) closeContactStore(state, 'shutdown');
  sessions.clear();
}

module.exports = { startBot, cancelFormerSession, revokePostedStatusesBeforeUnpair, forgetNumberData, connections, sessions, startTime, isConnecting, healthSummary, shutdownConnections, runHealthProbe };
