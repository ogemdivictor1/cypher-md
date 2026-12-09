import { BotGuardClient, getChallenge } from 'bgutils-js/botguard';
import { WebPoMinter } from 'bgutils-js/webpo';
import { buildURL, getHeaders } from 'bgutils-js/utils';

const REQUEST_KEY = 'O43z0dpjhgX20SCx4KAo';

let minter = null;
let visitorData = null;
let expiresAt = 0;
let mintingSession = null;

function safeSnippet(value, limit = 200) {
  return String(value || '').replace(/\s+/g, ' ').slice(0, limit) || '<empty>';
}

function describeChallenge(challenge) {
  const script = challenge?.interpreterJavascript?.privateDoNotAccessOrElseSafeScriptWrappedValue;
  const hash = challenge?.interpreterHash;
  return {
    hasChallenge: Boolean(challenge),
    programType: typeof challenge?.program,
    programLength: typeof challenge?.program === 'string' ? challenge.program.length : 0,
    globalName: challenge?.globalName || null,
    globalNameLength: typeof challenge?.globalName === 'string' ? challenge.globalName.length : 0,
    scriptType: typeof script,
    scriptLength: typeof script === 'string' ? script.length : 0,
    hashType: typeof hash,
    hashLength: typeof hash === 'string' ? hash.length : 0
  };
}

function describeIntegrity(data) {
  if (Array.isArray(data)) {
    return {
      kind: 'array',
      length: data.length,
      tokenType: typeof data[0],
      tokenLength: typeof data[0] === 'string' ? data[0].length : 0,
      ttlType: typeof data[1],
      mintType: typeof data[2],
      fallback: Boolean(data[3])
    };
  }
  if (data && typeof data === 'object') return { kind: 'object', keys: Object.keys(data).slice(0, 10) };
  return { kind: typeof data, isNull: data === null };
}

async function postJson(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    let detail = '';
    try {
      const data = await res.json();
      detail = data?.error || '';
    } catch (_) {}
    throw new Error(`${url} failed with HTTP ${res.status}${detail ? `: ${detail}` : ''}`);
  }
  return res.json();
}

async function report(stage, err, detail = '') {
  const message = err instanceof Error ? err.message : String(err);
  const suffix = detail ? ` detail=${detail}` : '';
  console.warn(`[CYPHER-PO] ${stage}: ${message}${suffix}`);
  try {
    await postJson('/api/youtube/po-diagnostic', { stage, message, detail });
  } catch (_) {}
}

async function mintSession() {
  if (mintingSession) return mintingSession;
  mintingSession = (async () => {
    const sessionRes = await fetch('/api/youtube/po-challenge');
    const session = await sessionRes.json();
    if (!sessionRes.ok || session.error) {
      throw new Error(`session status=${sessionRes.status} error=${session.error || '<none>'}`);
    }
    visitorData = session.visitorData;
    if (!visitorData) throw new Error('No YouTube visitor data');
    console.log(`[CYPHER-PO] session visitorDataLength=${visitorData.length}`);

    const challenge = await getChallenge({
      requestKey: REQUEST_KEY,
      fetchFunction: (...args) => fetch(...args)
    });
    const challengeShape = describeChallenge(challenge);
    console.log(`[CYPHER-PO] challenge ${JSON.stringify(challengeShape)}`);

    const script = challenge.interpreterJavascript?.privateDoNotAccessOrElseSafeScriptWrappedValue;
    if (!script) {
      throw new Error(`BotGuard challenge has no interpreter script; shape=${JSON.stringify(challengeShape)}`);
    }
    if (!challenge.program || !challenge.globalName) {
      throw new Error(`BotGuard challenge missing program or globalName; shape=${JSON.stringify(challengeShape)}`);
    }

    const scriptId = challenge.interpreterHash || 'botguard-interpreter';
    if (!document.getElementById(scriptId)) {
      const scriptEl = document.createElement('script');
      scriptEl.id = scriptId;
      scriptEl.type = 'text/javascript';
      scriptEl.textContent = script;
      document.head.appendChild(scriptEl);
    }
    if (!window[challenge.globalName]) {
      throw new Error(`BotGuard interpreter unavailable globalName=${challenge.globalName} shape=${JSON.stringify(challengeShape)}`);
    }

    const botguard = await BotGuardClient.create({
      program: challenge.program,
      globalName: challenge.globalName,
      globalObject: window
    });
    const webPoSignalOutput = [];
    const response = await botguard.snapshot({ webPoSignalOutput });
    if (!response) throw new Error('BotGuard returned an empty response');
    console.log(`[CYPHER-PO] snapshot responseType=${typeof response} responseLength=${typeof response === 'string' ? response.length : 0}`);

    const url = buildURL('GenerateIT');
    const res = await fetch(url, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify([REQUEST_KEY, response])
    });
    const raw = await res.text();
    if (!res.ok) {
      throw new Error(`GenerateIT url=${url} status=${res.status} body=${safeSnippet(raw)}`);
    }
    let data;
    try {
      data = JSON.parse(raw);
    } catch (err) {
      throw new Error(`GenerateIT url=${url} status=${res.status} invalid-json=${err.message} body=${safeSnippet(raw)}`);
    }
    const integrityShape = describeIntegrity(data);
    console.log(`[CYPHER-PO] GenerateIT url=${url} status=${res.status} shape=${JSON.stringify(integrityShape)}`);
    if (!data?.[0]) {
      throw new Error(`GenerateIT no token url=${url} status=${res.status} shape=${JSON.stringify(integrityShape)}`);
    }

    minter = await WebPoMinter.create({
      integrityToken: data[0],
      estimatedTtlSecs: data[1],
      mintRefreshThreshold: data[2],
      websafeFallbackToken: data[3]
    }, webPoSignalOutput);

    const lifetimeSecs = Math.max(
      600,
      (Number(data[1]) || 21600) - (Number(data[2]) || 0) - 300
    );
    expiresAt = Date.now() + lifetimeSecs * 1000;

    const token = await minter.mintAsWebsafeString(visitorData);
    await postJson('/api/youtube/po-token', { token, expires: expiresAt });
    console.log(`[CYPHER-PO] session token minted expiresInSecs=${lifetimeSecs}`);
    return token;
  })().catch(async (err) => {
    await report('mintSession', err);
    throw err;
  }).finally(() => {
    mintingSession = null;
  });
  return mintingSession;
}

async function mintBinding(binding) {
  if (!minter || expiresAt <= Date.now()) await mintSession();
  const token = await minter.mintAsWebsafeString(binding);
  await postJson('/api/youtube/po-token', { token, binding, expires: expiresAt });
  console.log(`[CYPHER-PO] binding token minted bindingLength=${binding.length}`);
  return token;
}

async function poll() {
  try {
    if (!minter || expiresAt <= Date.now()) await mintSession();
    const pending = await (await fetch('/api/youtube/po-request')).json();
    for (const binding of pending.bindings || []) {
      await mintBinding(binding);
    }
  } catch (err) {
    await report('poll', err);
  }
}

window.CypherYouTubePO = { mintSession, mintBinding, poll };

setTimeout(() => mintSession().catch(() => {}), 1500);
setInterval(poll, 3000);
setInterval(() => mintSession().catch(() => {}), 45 * 60 * 1000);
