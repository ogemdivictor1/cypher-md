const {
  makeWASocket,
  DisconnectReason,
  Browsers,
  fetchLatestBaileysVersion,
  proto
} = require('@whiskeysockets/baileys');

const ALLOWED_HISTORY_SYNC_TYPES = new Set([
  proto.HistorySync.HistorySyncType.INITIAL_BOOTSTRAP,
  proto.HistorySync.HistorySyncType.PUSH_NAME
]);

const storage = require('./storage');
const { Boom } = require('@hapi/boom');
const pino = require('pino');

const CUSTOM_PAIRING_CODE = (() => {
  const code = String(process.env.CYPHER_PAIRING_CODE || 'CYPHERMD').toUpperCase();
  return /^[0-9A-HJKMNP-TV-Z]{8}$/.test(code) ? code : 'CYPHERMD';
})();

async function pairWithWhiskey(phoneNumber, socket, accountType = 'normal') {
  const normalizedType = String(accountType || '').toLowerCase() === 'business' ? 'business' : 'normal';
  console.log('[TRACE] pair.start phone=' + phoneNumber + ' accountType=' + normalizedType);
  await storage.deleteAuthSession(phoneNumber).catch(() => {});

  const { state, saveCreds } = await storage.useAuthState(phoneNumber);
  console.log('[TRACE] pair.auth registered=' + !!state.creds.registered + ' me=' + (state.creds.me?.id || 'none'));

  const { version } = await fetchLatestBaileysVersion();

  return new Promise((resolve, reject) => {
    let resolved = false;
    let checkInterval = null;
    let conn = null;
    let currentCode = null;

    function cleanup() {
      try { conn?.ev?.removeAllListeners(); } catch (_) {}
      try { if (conn?.ws) conn.ws.close(); } catch (_) {}
      try { if (typeof conn?.end === 'function') conn.end(); } catch (_) {}
    }

    function startPairingSocket() {
      if (resolved) return;

      const pairBrowser = normalizedType === 'business' ? Browsers.androidBusiness('14') : Browsers.android('14');
      const identityLabel = normalizedType === 'business'
        ? 'SMB_ANDROID/ANDROID_PHONE/CHROME webInfo=true'
        : 'ANDROID/ANDROID_PHONE/CHROME webInfo=false';
      console.log('[TRACE] pair.identity phone=' + phoneNumber + ' accountType=' + normalizedType + ' expected=' + identityLabel + ' browser=' + JSON.stringify(pairBrowser));

      conn = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: 'silent' }),
        printQRInTerminal: false,
        browser: pairBrowser,
        connectTimeoutMs: 60000,
        defaultQueryTimeoutMs: 60000,
        syncFullHistory: false,
        shouldSyncHistoryMessage: ({ syncType }) => ALLOWED_HISTORY_SYNC_TYPES.has(syncType)
      });

      conn.ev.on('creds.update', async () => {
        await saveCreds();
        console.log('[TRACE] pair.creds registered=' + !!state.creds.registered + ' me=' + (state.creds.me?.id || 'none'));
      });

      if (!conn.authState.creds.registered && phoneNumber && !currentCode) {
        setTimeout(async () => {
          try {
            let code = await conn.requestPairingCode(phoneNumber, CUSTOM_PAIRING_CODE);
            console.log('[PAIR] custom code=', CUSTOM_PAIRING_CODE);
            code = code || CUSTOM_PAIRING_CODE;
            currentCode = code;
            socket.emit('pairing-code', code);
            console.log('[PAIR] code:', code);
            console.log('[TRACE] pair.code code=' + code + ' registered=' + !!state.creds.registered);
          } catch (err) {
            console.error('[PAIR] failed to generate pairing code:', err);
            socket.emit('error', 'Failed to generate pairing code');
            if (!resolved) {
              resolved = true;
              reject(err);
            }
          }
        }, 3000);
      }

      conn.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect } = update;

        if (connection === 'close') {
          const reason = new Boom(lastDisconnect?.error)?.output?.statusCode;
          console.log(`[PAIR] closed reason=${reason} err=${lastDisconnect?.error?.message || ''}`);
          console.log('[TRACE] pair.close reason=' + reason + ' registered=' + !!conn.authState?.creds?.registered + ' me=' + (conn.authState?.creds?.me?.id || 'none'));

          cleanup();

          if (checkInterval) {
            clearInterval(checkInterval);
            checkInterval = null;
          }
          if (resolved) return;

          if (reason === 515) {
            console.log('[PAIR] 515 restart required, reconnecting with same code...');
            setTimeout(startPairingSocket, 3000);
            return;
          }

          if (reason === DisconnectReason.loggedOut) {
            socket.emit('logged-out', 'WhatsApp session logged out');
            await storage.deleteAuthSession(phoneNumber).catch(() => {});
            resolved = true;
            reject(new Error('Logged out'));
            return;
          }

          socket.emit('error', 'Connection closed, please try again');
          resolved = true;
          reject(new Error('Connection closed'));
          return;
        }

        if (connection === 'open') {
          console.log('[PAIR] connection opened');
          socket.emit('connected', 'WhatsApp connected');

          checkInterval = setInterval(() => {
            if (!conn.authState?.creds?.registered) return;

            clearInterval(checkInterval);
            checkInterval = null;
            saveCreds().catch(() => {});
            console.log('[TRACE] pair.finish registered=true me=' + (conn.authState?.creds?.me?.id || 'none'));

            setTimeout(() => {
              cleanup();
              if (!resolved) {
                resolved = true;
                resolve({ state, saveCreds });
              }
            }, 2000);
          }, 2000);

          setTimeout(() => {
            if (checkInterval) {
              clearInterval(checkInterval);
              checkInterval = null;
            }
            cleanup();
            if (!resolved) {
              resolved = true;
              reject(new Error('Pairing timeout (120s)'));
            }
          }, 120000);
        }
      });
    }

    startPairingSocket();
  });
}

module.exports = { pairWithWhiskey };
