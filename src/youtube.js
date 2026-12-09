const vm = require('node:vm');
const http = require('node:http');
const https = require('node:https');

const LARGE_HEADER_LIMIT = 1024 * 1024;
const REQUEST_KEY = 'O43z0dpjhgX20SCx4KAo';
const ID_REGEX = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/|music\.youtube\.com\/watch\?(?:.*&)?v=)([\w-]{11})/;

let youtubePromise = null;
let ytNodes = null;
let autoPoToken = null;
let autoPoJob = null;
let lastPoError = null;
let webViewPoToken = null;
const webViewBoundTokens = new Map();
const pendingWebViewMints = new Map();

const enabled = (value) => Boolean(value) && !/^(0|false|no|off)$/i.test(String(value));

function getVideoId(input) {
  const text = String(input || '').trim();
  const match = ID_REGEX.exec(text);
  if (match) return match[1];
  if (/^[\w-]{11}$/.test(text)) return text;
  throw new Error('That is not a YouTube link');
}

async function getVideoMeta(input) {
  let id;
  try {
    id = getVideoId(input);
  } catch (_) {
    return null;
  }
  const fallback = { id, title: '', channel: '', seconds: 0, thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` };
  try {
    const yt = await getYouTube();
    const info = await yt.getBasicInfo(id);
    const basic = info?.basic_info || {};
    return {
      id,
      title: toSearchText(basic.title),
      channel: toSearchText(basic.author),
      seconds: basic.duration || 0,
      thumbnail: fallback.thumbnail
    };
  } catch (err) {
    console.error(`[YOUTUBE] getVideoMeta failed id=${id} error=${err?.message || String(err)} stack=${err?.stack || '<none>'}`);
    return fallback;
  }
}

function largeHeaderFetch(input, init = {}) {
  const requestUrl = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
  const method = init.method || (typeof input === 'object' && input.method) || 'GET';
  const headers = {};
  const sourceHeaders = init.headers || (typeof input === 'object' && input.headers) || {};
  if (typeof sourceHeaders.forEach === 'function') {
    sourceHeaders.forEach((value, key) => { headers[key] = value; });
  } else if (Array.isArray(sourceHeaders)) {
    for (const [key, value] of sourceHeaders) headers[key] = value;
  } else {
    Object.assign(headers, sourceHeaders);
  }
  const body = init.body;
  if (body !== undefined && body !== null && headers['content-length'] === undefined && headers['Content-Length'] === undefined) {
    const bodyBuffer = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : String(body));
    headers['Content-Length'] = String(bodyBuffer.length);
  }

  return new Promise((resolve, reject) => {
    const transport = requestUrl.protocol === 'https:' ? https : http;
    const request = transport.request(requestUrl, { method, headers, maxHeaderSize: LARGE_HEADER_LIMIT }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        const responseHeaders = new Headers();
        for (const [key, value] of Object.entries(response.headers)) {
          if (Array.isArray(value)) {
            for (const item of value) responseHeaders.append(key, item);
          } else if (value !== undefined) {
            responseHeaders.append(key, value);
          }
        }
        resolve(new Response(Buffer.concat(chunks), {
          status: response.statusCode,
          statusText: response.statusMessage,
          headers: responseHeaders
        }));
      });
    });
    request.on('error', reject);
    if (body !== undefined && body !== null) {
      request.write(Buffer.isBuffer(body) ? body : typeof body === 'string' ? body : String(body));
    }
    request.end();
  });
}

async function getYouTube() {
  if (!youtubePromise) {
    youtubePromise = (async () => {
      const mod = await import('youtubei.js');
      ytNodes = mod.YTNodes || ytNodes;
      if (mod.Log?.setLevel && mod.Log.Level?.ERROR !== undefined) mod.Log.setLevel(mod.Log.Level.ERROR);
      if (mod.Platform?.shim) {
        mod.Platform.shim.fetch = largeHeaderFetch;
        mod.Platform.shim.eval = async (data) => {
          try {
            return vm.runInNewContext(`(function () {\n${data.output}\n})()`, {}, { timeout: 5000 });
          } catch (err) {
            if (err instanceof Error && /timed out/i.test(err.message)) throw err;
            return new Function(data.output)();
          }
        };
      }
      const manualToken = process.env.YOUTUBE_PO_TOKEN || undefined;
      return mod.Innertube.create({
        cache: new mod.UniversalCache(false),
        generate_session_locally: false,
        po_token: manualToken,
        fetch: largeHeaderFetch
      });
    })().catch((err) => {
      youtubePromise = null;
      throw err;
    });
  }
  return youtubePromise;
}

function applyPoToken(yt, token) {
  if (!token) return;
  yt.session.po_token = token;
  if (yt.session.player) yt.session.player.po_token = token;
}

async function getSessionInfo() {
  const yt = await getYouTube();
  const visitorData = yt.session?.context?.client?.visitorData;
  if (!visitorData) throw new Error('YouTube session has no visitor data');
  console.log(`[YOUTUBE] session info visitorDataLength=${visitorData.length}`);
  return { visitorData };
}

const webViewEnabled = () => enabled(process.env.YOUTUBE_WEBVIEW_PO_TOKEN);

function setWebViewPoToken(token, expiresAt, binding) {
  if (!token) return false;
  const expires = Number(expiresAt) || Date.now() + 30 * 60 * 1000;
  if (binding) {
    webViewBoundTokens.set(binding, { token, expires });
    const pending = pendingWebViewMints.get(binding);
    if (pending) {
      clearTimeout(pending.timer);
      pendingWebViewMints.delete(binding);
      pending.resolve(token);
    }
    return true;
  }
  webViewPoToken = { token, expires };
  if (youtubePromise) {
    youtubePromise.then((yt) => applyPoToken(yt, token)).catch(() => {});
  }
  return true;
}

function getPendingWebViewMints() {
  const now = Date.now();
  for (const [binding, value] of webViewBoundTokens) {
    if (value.expires <= now) webViewBoundTokens.delete(binding);
  }
  return [...pendingWebViewMints.keys()];
}

function requestWebViewPoMint(binding, timeout = 60000) {
  if (!webViewEnabled() || !binding) return Promise.resolve(null);
  const cached = webViewBoundTokens.get(binding);
  if (cached && cached.expires > Date.now()) return Promise.resolve(cached.token);
  if (pendingWebViewMints.has(binding)) return pendingWebViewMints.get(binding).promise;

  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  const timer = setTimeout(() => {
    pendingWebViewMints.delete(binding);
    reject(new Error(`WebView PO token timed out for ${binding}`));
  }, timeout);
  pendingWebViewMints.set(binding, { promise, resolve, reject, timer });
  return promise;
}

async function waitForWebViewPoToken(timeout = 15000) {
  if (!webViewEnabled()) return null;
  if (webViewPoToken && webViewPoToken.expires > Date.now()) return webViewPoToken;
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    if (webViewPoToken && webViewPoToken.expires > Date.now()) return webViewPoToken;
  }
  return null;
}

async function getPoChallenge() {
  const yt = await getYouTube();
  const visitorData = yt.session?.context?.client?.visitorData;
  if (!visitorData) throw new Error('YouTube session has no visitor data');

  const challengeResponse = await yt.getAttestationChallenge('ENGAGEMENT_TYPE_UNBOUND');
  const challenge = challengeResponse?.bg_challenge;
  if (!challenge) throw new Error('YouTube did not return a BotGuard challenge');

  const wrappedUrl = challenge.interpreter_url?.private_do_not_access_or_else_trusted_resource_url_wrapped_value;
  if (!wrappedUrl) throw new Error('BotGuard challenge has no interpreter URL');
  const interpreterUrl = wrappedUrl.startsWith('//') ? `https:${wrappedUrl}` : wrappedUrl;
  const script = await (await fetch(interpreterUrl)).text();
  return { visitorData, challenge, script };
}

function describeIntegrityData(data) {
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

function safeSnippet(value, limit = 200) {
  return String(value || '').replace(/\s+/g, ' ').slice(0, limit) || '<empty>';
}

async function requestPoIntegrity(response) {
  if (!response) throw new Error('BotGuard returned no response');
  const { buildURL, getHeaders } = await import('bgutils-js/utils');
  const attempts = [];
  for (const useYouTubeApi of [false, true]) {
    const label = useYouTubeApi ? 'youtube' : 'jnn-pa';
    const url = buildURL('GenerateIT', useYouTubeApi);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify([REQUEST_KEY, response])
      });
      const raw = await res.text();
      if (!res.ok) {
        const detail = safeSnippet(raw);
        const attempt = `${label}: status=${res.status} body=${detail}`;
        attempts.push(attempt);
        console.error(`[YOUTUBE] GenerateIT ${label} failed ${attempt} url=${url}`);
        continue;
      }
      let data;
      try {
        data = JSON.parse(raw);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const attempt = `${label}: status=${res.status} invalid-json=${message} body=${safeSnippet(raw)}`;
        attempts.push(attempt);
        console.error(`[YOUTUBE] GenerateIT ${label} failed ${attempt} url=${url}`);
        continue;
      }
      const shape = describeIntegrityData(data);
      const integrityToken = Array.isArray(data) ? data[0] : undefined;
      if (!integrityToken) {
        const attempt = `${label}: status=${res.status} no-token shape=${JSON.stringify(shape)}`;
        attempts.push(attempt);
        console.error(`[YOUTUBE] GenerateIT ${label} failed ${attempt} url=${url}`);
        continue;
      }
      console.log(`[YOUTUBE] GenerateIT ${label} success status=${res.status} ttl=${shape.ttlType} fallback=${shape.fallback}`);
      return {
        integrityToken,
        estimatedTtlSecs: data[1],
        mintRefreshThreshold: data[2],
        websafeFallbackToken: data[3],
        endpoint: label
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const attempt = `${label}: exception=${message}`;
      attempts.push(attempt);
      console.error(`[YOUTUBE] GenerateIT ${label} failed ${attempt} url=${url} stack=${err instanceof Error ? safeSnippet(err.stack, 500) : '<none>'}`);
    }
  }
  throw new Error(`GenerateIT attempts: ${attempts.join(' | ')}`);
}

async function exchangePoIntegrity(response) {
  return requestPoIntegrity(response);
}

function fakeContext2D() {
  const imageData = (width, height) => ({
    width: Math.max(1, Number(width) || 1),
    height: Math.max(1, Number(height) || 1),
    data: new Uint8ClampedArray(Math.max(1, Number(width) || 1) * Math.max(1, Number(height) || 1) * 4)
  });
  return {
    canvas: null,
    fillStyle: '#000000',
    strokeStyle: '#000000',
    font: '12px sans-serif',
    globalAlpha: 1,
    lineWidth: 1,
    textAlign: 'start',
    textBaseline: 'alphabetic',
    clearRect() {},
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    fill() {},
    stroke() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    drawImage() {},
    measureText(text) {
      return { width: String(text || '').length * 8 };
    },
    fillText() {},
    strokeText() {},
    createImageData(width, height) {
      return imageData(width, height);
    },
    getImageData(x, y, width, height) {
      return imageData(width, height);
    },
    putImageData() {},
    createLinearGradient() {
      return { addColorStop() {} };
    },
    createRadialGradient() {
      return { addColorStop() {} };
    },
    createPattern() {
      return {};
    }
  };
}

function ensureBrowserShim() {
  if (globalThis.window?.document?.createElement) return;

  class HTMLElement {}
  class HTMLCanvasElement extends HTMLElement {
    constructor() {
      super();
      this.width = 300;
      this.height = 150;
      this.style = {};
      this._context = null;
    }
    getContext(type) {
      if (type !== '2d') return null;
      if (!this._context) {
        this._context = fakeContext2D();
        this._context.canvas = this;
      }
      return this._context;
    }
    toDataURL() {
      return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2XFAAAAAASUVORK5CYII=';
    }
    toBlob(callback, type = 'image/png') {
      const bytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
      callback(typeof Blob === 'function' ? new Blob([bytes], { type }) : null);
    }
  }

  const doc = {
    readyState: 'complete',
    visibilityState: 'visible',
    hidden: false,
    title: '',
    URL: 'https://www.youtube.com/',
    documentURI: 'https://www.youtube.com/',
    referrer: 'https://www.youtube.com/',
    characterSet: 'UTF-8',
    head: { appendChild() {}, removeChild() {}, insertBefore() {} },
    body: { appendChild() {}, removeChild() {}, insertBefore() {} },
    documentElement: { appendChild() {}, style: {} },
    createElement(tag) {
      const name = String(tag || '').toLowerCase();
      if (name === 'canvas') return new HTMLCanvasElement();
      const element = new HTMLElement();
      element.tagName = name.toUpperCase();
      element.style = {};
      element.appendChild = () => {};
      element.setAttribute = () => {};
      element.getAttribute = () => null;
      return element;
    },
    createElementNS(_ns, tag) {
      return this.createElement(tag);
    },
    createTextNode(text) {
      return { nodeType: 3, textContent: String(text) };
    },
    getElementById() {
      return null;
    },
    getElementsByTagName() {
      return [];
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return true;
    }
  };

  const win = {
    document: doc,
    origin: 'https://www.youtube.com',
    location: {
      href: 'https://www.youtube.com/',
      protocol: 'https:',
      host: 'www.youtube.com',
      hostname: 'www.youtube.com',
      pathname: '/',
      search: '',
      hash: '',
      origin: 'https://www.youtube.com'
    },
    navigator: {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
      language: 'en-US',
      languages: ['en-US', 'en'],
      platform: 'Win32',
      hardwareConcurrency: 4,
      deviceMemory: 8,
      webdriver: false
    },
    screen: { width: 1920, height: 1080, availWidth: 1920, availHeight: 1080, colorDepth: 24 },
    innerWidth: 1920,
    innerHeight: 1080,
    outerWidth: 1920,
    outerHeight: 1080,
    devicePixelRatio: 1,
    HTMLElement,
    HTMLCanvasElement,
    Element: HTMLElement,
    Event: class Event {},
    CustomEvent: class CustomEvent {},
    Image: class Image {},
    Blob: typeof Blob === 'function' ? Blob : class Blob {},
    URL: typeof URL === 'function' ? URL : class URL {},
    TextEncoder: typeof TextEncoder === 'function' ? TextEncoder : class TextEncoder {},
    TextDecoder: typeof TextDecoder === 'function' ? TextDecoder : class TextDecoder {},
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
    requestAnimationFrame(cb) {
      return setTimeout(() => cb(Date.now()), 16);
    },
    cancelAnimationFrame(id) {
      clearTimeout(id);
    },
    getComputedStyle() {
      return { color: '#000000', backgroundColor: 'rgba(0, 0, 0, 0)', fontFamily: 'sans-serif' };
    },
    matchMedia() {
      return {
        matches: false,
        media: '',
        onchange: null,
        addListener() {},
        removeListener() {},
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent() {
          return true;
        }
      };
    },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return true;
    }
  };
  win.window = win;
  win.self = win;
  win.top = win;
  win.parent = win;

  for (const [key, value] of Object.entries({
    window: win,
    document: doc,
    location: win.location,
    origin: win.origin,
    HTMLElement,
    HTMLCanvasElement,
    requestAnimationFrame: win.requestAnimationFrame,
    cancelAnimationFrame: win.cancelAnimationFrame,
    getComputedStyle: win.getComputedStyle,
    matchMedia: win.matchMedia
  })) {
    if (globalThis[key] === undefined) {
      Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
    }
  }
}

async function ensurePoToken(yt) {
  const manual = process.env.YOUTUBE_PO_TOKEN;
  if (manual) {
    return {
      source: 'manual',
      token: manual,
      visitorData: null,
      expires: Number.MAX_SAFE_INTEGER,
      mintFor: async () => manual
    };
  }

  if (webViewEnabled()) {
    const webView = await waitForWebViewPoToken(15000);
    if (webView) {
      return {
        source: 'webview',
        token: webView.token,
        visitorData: null,
        expires: webView.expires,
        mintFor: (binding) => requestWebViewPoMint(binding)
      };
    }
  }

  if (!enabled(process.env.YOUTUBE_AUTO_PO_TOKEN)) return null;

  if (autoPoToken && autoPoToken.expires > Date.now()) return autoPoToken;
  if (autoPoJob) return autoPoJob;

  autoPoJob = (async () => {
    try {
      ensureBrowserShim();
      const visitorData = yt.session?.context?.client?.visitorData;
      if (!visitorData) throw new Error('YouTube session has no visitor data');

      const challengeResponse = await yt.getAttestationChallenge('ENGAGEMENT_TYPE_UNBOUND');
      const challenge = challengeResponse?.bg_challenge;
      if (!challenge) throw new Error('YouTube did not return a BotGuard challenge');

      const wrappedUrl = challenge.interpreter_url?.private_do_not_access_or_else_trusted_resource_url_wrapped_value;
      if (!wrappedUrl) throw new Error('BotGuard challenge has no interpreter URL');
      const interpreterUrl = wrappedUrl.startsWith('//') ? `https:${wrappedUrl}` : wrappedUrl;
  const script = await (await largeHeaderFetch(interpreterUrl)).text();
      new Function(script)();

      const { BotGuardClient } = await import('bgutils-js/botguard');
      const { WebPoMinter } = await import('bgutils-js/webpo');

      const botguard = await BotGuardClient.create({
        program: challenge.program,
        globalName: challenge.global_name,
        globalObject: globalThis
      });
      const webPoSignalOutput = [];
      const botguardResponse = await botguard.snapshot({ webPoSignalOutput });
      if (!botguardResponse) throw new Error('BotGuard returned an empty response');

      const integrity = await requestPoIntegrity(botguardResponse);
      const minter = await WebPoMinter.create({
        integrityToken: integrity.integrityToken,
        estimatedTtlSecs: integrity.estimatedTtlSecs,
        mintRefreshThreshold: integrity.mintRefreshThreshold,
        websafeFallbackToken: integrity.websafeFallbackToken
      }, webPoSignalOutput);
      const token = await minter.mintAsWebsafeString(visitorData);
      const lifetimeSecs = Math.max(600, (integrity.estimatedTtlSecs || 21600) - (integrity.mintRefreshThreshold || 0) - 300);

      autoPoToken = {
        source: 'auto',
        token,
        visitorData,
        expires: Date.now() + lifetimeSecs * 1000,
        mintFor: (binding) => minter.mintAsWebsafeString(binding)
      };
      lastPoError = null;
      applyPoToken(yt, token);
      return autoPoToken;
    } catch (err) {
      autoPoToken = null;
      lastPoError = err instanceof Error ? err.message : String(err);
      console.warn(`[YOUTUBE] PO token unavailable: ${lastPoError}`);
      return null;
    } finally {
      autoPoJob = null;
    }
  })();

  return autoPoJob;
}

function clientList(hasToken) {
  const custom = String(process.env.YOUTUBE_CLIENTS || '')
    .split(',')
    .map((value) => value.trim().toUpperCase())
    .filter(Boolean);
  if (custom.length) return custom;
  // IOS/ANDROID/TV historically hand back playable media URLs without strict PO-token
  // enforcement; put them first so a working client is tried before slow/blocked ones.
  if (hasToken) return ['YTMUSIC', 'IOS', 'ANDROID', 'ANDROID_VR', 'TV', 'WEB', 'MWEB', 'WEB_EMBEDDED'];
  return ['YTMUSIC', 'IOS', 'ANDROID', 'MWEB', 'ANDROID_VR', 'WEB_EMBEDDED'];
}

function hasDirectUrls(info) {
  const formats = [...(info.streaming_data?.formats || []), ...(info.streaming_data?.adaptive_formats || [])];
  return formats.some((format) => format.url || format.signature_cipher || format.cipher);
}

function describeError(err) {
  if (!(err instanceof Error)) return String(err);
  const response = err.info?.response;
  const status = response?.status;
  if (status === 403) {
    let host = 'none';
    try {
      host = new URL(response.url).host;
    } catch (_) {}
    return `HTTP 403: YouTube refused the download (statusText=${response.statusText || 'none'} host=${host})`;
  }
  return status ? `${err.message} (HTTP ${status})` : err.message;
}

async function streamToBuffer(stream, maxBytes) {
  if (Buffer.isBuffer(stream)) return stream;
  const chunks = [];
  let size = 0;

  if (stream && typeof stream.getReader === 'function') {
    const reader = stream.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      size += chunk.length;
      if (maxBytes > 0 && size > maxBytes) {
        await reader.cancel();
        throw new Error(`Audio is too large (over ${Math.round(maxBytes / 1024 / 1024)} MB)`);
      }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  if (stream && typeof stream[Symbol.asyncIterator] === 'function') {
    for await (const value of stream) {
      const chunk = Buffer.from(value);
      size += chunk.length;
      if (maxBytes > 0 && size > maxBytes) throw new Error(`Audio is too large (over ${Math.round(maxBytes / 1024 / 1024)} MB)`);
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  throw new Error('YouTube returned an unsupported audio stream');
}

function detailsOf(info) {
  const basic = info.basic_info || {};
  const id = basic.id || '';
  return {
    id,
    url: `https://youtu.be/${id}`,
    title: basic.title || 'Untitled',
    channel: basic.author || basic.channel?.name || 'Unknown',
    seconds: basic.duration || 0,
    thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
  };
}

async function withStreamingInfo(id, task, clients) {
  const yt = await getYouTube();
  const po = await ensurePoToken(yt);
  applyPoToken(yt, po?.token);
  console.log(`[YOUTUBE] po source=${po?.source || 'none'} tokenLength=${po?.token?.length || 0} sessionApplied=${Boolean(yt.session?.po_token)}`);

  const list = clients || clientList(Boolean(po));
  const attempts = [];

  for (const client of list) {
    try {
      const minted = po
        ? await po.mintFor(id).catch((err) => {
            console.log(`[YOUTUBE] binding mint failed id=${id} error=${err?.message || String(err)}`);
            return null;
          })
        : await requestWebViewPoMint(id).catch((err) => {
            console.log(`[YOUTUBE] webview mint failed id=${id} error=${err?.message || String(err)}`);
            return null;
          });
      const poToken = minted || po?.token || undefined;
      if (!minted && po) console.log(`[YOUTUBE] binding missing id=${id} using session token`);
      console.log(`[YOUTUBE] getInfo client=${client} poSource=${minted ? 'binding' : po ? 'session' : 'none'} tokenLength=${poToken?.length || 0}`);
      const info = await yt.getInfo(id, { client, po_token: poToken });
      const status = info.playability_status?.status;
      const formatCount = [...(info.streaming_data?.formats || []), ...(info.streaming_data?.adaptive_formats || [])].length;
      const direct = hasDirectUrls(info);
      console.log(`[YOUTUBE] getInfo client=${client} status=${status || 'OK'} formats=${formatCount} direct=${direct}`);
      if (status && status !== 'OK') {
        const reason = info.playability_status?.reason || `not playable (${status})`;
        console.warn(`[YOUTUBE] getInfo client=${client} rejected status=${status} reason=${reason}`);
        attempts.push(`${client}: ${reason}`);
        continue;
      }
      if (!formatCount) {
        console.warn(`[YOUTUBE] getInfo client=${client} rejected reason=no-formats`);
        attempts.push(`${client}: no formats`);
        continue;
      }
      if (poToken) applyPoToken(yt, poToken);
      console.log(`[YOUTUBE] getInfo client=${client} streamPotLength=${yt.session.player?.po_token?.length || 0}`);
      return await task(info, client, poToken, po?.token);
    } catch (err) {
      const reason = describeError(err);
      const response = err?.info?.response;
      let bodySnippet = 'none';
      let headerNames = 'none';
      try {
        if (response?.headers?.keys) headerNames = [...response.headers.keys()].join(',');
        if (response?.text) {
          const body = await response.text();
          bodySnippet = body
            .replace(/https?:\/\/\S+/g, 'url')
            .replace(/[A-Za-z0-9_-]{40,}/g, 'redacted')
            .replace(/\s+/g, ' ')
            .slice(0, 300) || 'empty';
        }
      } catch (readErr) {
        bodySnippet = `readFailed:${readErr?.message || String(readErr)}`;
      }
      console.warn(`[YOUTUBE] getInfo client=${client} failed reason=${reason} responseStatus=${response?.status || 'none'} responseStatusText=${response?.statusText || 'none'} responseHeaders=${headerNames} responseBody=${bodySnippet}`);
      if (/longer than|too large/i.test(reason)) throw err;
      attempts.push(`${client}: ${reason}`);
    }
  }

  if (attempts.some((attempt) => attempt.includes('HTTP 403'))) {
    autoPoToken = null;
  }
  throw new Error(attempts.join(' | ') || lastPoError || 'No downloadable YouTube format');
}

const SEARCH_STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'by', 'with', 'to', 'in', 'on', 'for',
  'feat', 'ft', 'featuring', 'official', 'video', 'audio', 'lyrics', 'lyric',
  'hd', 'hq', 'mv', 'music', 'song', 'version', 'full'
]);

const SEARCH_NOISE_WORDS = ['reaction', 'cover', 'remix', 'slowed', 'reverb', 'nightcore', '8d', 'mashup', 'instrumental', 'karaoke'];

function toSearchText(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  try {
    const text = String(value);
    return text === '[object Object]' ? '' : text;
  } catch (_) {
    return '';
  }
}

function searchTokens(text) {
  return toSearchText(text)
    .toLowerCase()
    .replace(/[\[\](){}]/g, ' ')
    .split(/[^a-z0-9]+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2 && !SEARCH_STOPWORDS.has(token));
}

function parseViewCount(value) {
  if (value === undefined || value === null) return 0;
  const match = /([\d.]+)\s*([KMB])?/i.exec(toSearchText(value).replace(/,/g, ''));
  if (!match) return 0;
  let number = Number(match[1]);
  if (!Number.isFinite(number)) return 0;
  const unit = (match[2] || '').toUpperCase();
  if (unit === 'K') number *= 1e3;
  else if (unit === 'M') number *= 1e6;
  else if (unit === 'B') number *= 1e9;
  return number;
}

function deriveVideoArtist(title, channel) {
  const text = toSearchText(title);
  const parts = text.split(/\s+[-–—]\s+/).map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const prefix = parts[0];
    if (prefix && prefix.length <= 40 && !/^(official|video|audio|lyrics?|hd|hq|mv)$/i.test(prefix)) {
      return prefix;
    }
  }
  return toSearchText(channel) || 'Unknown';
}

function scoreSearchCandidate(candidate, query, tokens) {
  const title = toSearchText(candidate.title).toLowerCase();
  const channel = toSearchText(candidate.channel).toLowerCase();
  const artistText = toSearchText(candidate.artist || candidate.channel) || 'Unknown';
  const artist = artistText.toLowerCase();
  const haystack = `${title} ${channel} ${artist}`;
  let matched = 0;
  let titleMatched = 0;
  for (const token of tokens) {
    if (haystack.includes(token)) matched += 1;
    if (title.includes(token)) titleMatched += 1;
  }
  const ratio = tokens.length ? matched / tokens.length : 0;
  const queryLower = query.toLowerCase();
  const phrase = title.includes(queryLower);
  let penalty = 0;
  for (const word of SEARCH_NOISE_WORDS) {
    if (title.includes(word) && !queryLower.includes(word)) penalty += 0.5;
  }
  const official = /official|vevo|topic/.test(`${title} ${channel}`);
  const isMusic = candidate.kind === 'song';
  const lyrics = /\blyric/i.test(title);
  const officialAudio = isMusic || /\bofficial\s+audio\b/i.test(title) || /- topic$/i.test(channel);
  const officialVideo = /\bofficial\s+(music\s+)?video\b|\bofficial\s+visuali[sz]er\b|\bvevo\b/i.test(`${title} ${channel}`);
  const compactQuery = tokens.join('');
  const compactArtist = artist.replace(/[^a-z0-9]/g, '');
  const artistMatch = compactArtist.length >= 2 && compactQuery.includes(compactArtist);
  const views = candidate.views || 0;
  const popularity = views > 0 ? Math.min(1, Math.log10(views + 1) / 10) : 0;

  let boost = 0;
  if (isMusic) boost += 2.0;
  if (artistMatch) boost += 1.5;
  if (!isMusic) {
    if (officialAudio) boost += 1.0;
    else if (officialVideo) boost += 0.6;
    else if (official) boost += 0.2;
  }
  if (lyrics) boost -= 1.5;

  const score = ratio * 2 + (phrase ? 1 : 0) + popularity - penalty + boost;
  return {
    score, matched, titleMatched, ratio, phrase, penalty, official,
    officialAudio, officialVideo, isMusic, lyrics, artist: artistText, artistMatch, views, popularity
  };
}

function mapMusicItem(item) {
  if (!item?.id) return null;
  const artists = item.artists?.map((artist) => artist.name).filter(Boolean).join(', ');
  return {
    kind: 'song',
    id: item.id,
    url: `https://youtu.be/${item.id}`,
    title: toSearchText(item.title) || 'Untitled',
    channel: artists || toSearchText(item.author?.name) || 'Unknown',
    artist: artists || toSearchText(item.author?.name) || 'Unknown',
    seconds: item.duration?.seconds || 0,
    duration: item.duration?.text || '',
    views: parseViewCount(item.views),
    thumbnail: item.thumbnail?.contents?.at(-1)?.url?.replace(/w\d+-h\d+/, 'w544-h544') || `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`
  };
}

function mapVideoItem(video) {
  const id = video?.video_id || video?.id;
  if (!id) return null;
  return {
    kind: 'video',
    id,
    url: `https://youtu.be/${id}`,
    title: toSearchText(video.title) || 'Untitled',
    channel: toSearchText(video.author?.name) || 'Unknown',
    artist: deriveVideoArtist(video.title, video.author?.name),
    seconds: video.duration?.seconds || 0,
    duration: video.duration?.text || '',
    views: parseViewCount(video.view_count),
    thumbnail: video.best_thumbnail?.url || video.thumbnails?.at?.(-1)?.url || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
  };
}

async function searchSongs(query, options = {}) {
  const yt = await getYouTube();
  const text = String(query || '').trim();
  const limit = Math.min(Math.max(Number(options.limit) || 5, 1), 10);
  if (!text) return { query: text, source: 'none', results: [] };

  const tokens = searchTokens(text);
  const byId = new Map();
  const push = (candidate) => {
    if (!candidate || !candidate.id) return;
    const existing = byId.get(candidate.id);
    if (!existing || (candidate.views || 0) > (existing.views || 0)) byId.set(candidate.id, candidate);
  };

  const [musicOutcome, videoOutcome] = await Promise.allSettled([
    yt.music.search(text, { type: 'song' }),
    yt.search(text, { type: 'video' })
  ]);

  if (musicOutcome.status === 'fulfilled') {
    const items = (musicOutcome.value?.songs?.contents || []).slice(0, 12);
    for (const item of items) push(mapMusicItem(item));
    console.log(`[YOUTUBE] search music queryLength=${text.length} tokens=${tokens.length} raw=${items.length} kept=${byId.size}`);
  } else {
    console.error(`[YOUTUBE] search music failed queryLength=${text.length} error=${musicOutcome.reason?.message || String(musicOutcome.reason)} stack=${musicOutcome.reason?.stack || '<none>'}`);
  }

  if (videoOutcome.status === 'fulfilled') {
    const results = videoOutcome.value;
    const videos = typeof results.videos?.filterType === 'function' && ytNodes?.Video
      ? results.videos.filterType(ytNodes.Video)
      : (results.videos || []);
    const list = (typeof videos?.slice === 'function' ? videos.slice(0, 12) : videos) || [];
    for (const video of list) push(mapVideoItem(video));
    console.log(`[YOUTUBE] search video queryLength=${text.length} raw=${list.length} kept=${byId.size}`);
  } else {
    console.error(`[YOUTUBE] search video failed queryLength=${text.length} error=${videoOutcome.reason?.message || String(videoOutcome.reason)} stack=${videoOutcome.reason?.stack || '<none>'}`);
  }

  const collected = [...byId.values()].map((candidate) => ({
    ...candidate,
    ...scoreSearchCandidate(candidate, text, tokens)
  }));
  collected.sort((a, b) => b.score - a.score || (a.seconds || Number.MAX_SAFE_INTEGER) - (b.seconds || Number.MAX_SAFE_INTEGER));
  const results = collected.slice(0, limit);
  if (!results.length) {
    console.warn(`[YOUTUBE] search empty queryLength=${text.length}`);
  } else {
    console.log(`[YOUTUBE] search top=${JSON.stringify(results.map((r) => ({
      id: r.id,
      kind: r.kind,
        score: Number(r.score.toFixed(3)),
        ratio: Number(r.ratio.toFixed(2)),
        phrase: r.phrase,
        official: r.official,
        isMusic: r.isMusic,
        artistMatch: r.artistMatch,
        lyrics: r.lyrics,
        views: r.views,
        seconds: r.seconds,
        artist: (r.artist || '').slice(0, 40),
        title: r.title.slice(0, 60)
    })))}`);
  }
  return { query: text, source: results.some((r) => r.kind === 'song') ? 'music' : (results.length ? 'video' : 'none'), results };
}

async function searchSong(query) {
  const { results } = await searchSongs(query, { limit: 1 });
  return results[0] || null;
}

function readEbmlVint(buffer, offset, keepMarker = false) {
  const first = buffer[offset];
  if (first === undefined) throw new Error('EBML truncated');
  let length = 1;
  while (length <= 8 && (first & (0x80 >> (length - 1))) === 0) length += 1;
  if (length > 8) throw new Error('Invalid EBML vint');
  let value = keepMarker ? first : first & (0x7f >> (length - 1));
  for (let i = 1; i < length; i += 1) {
    const byte = buffer[offset + i];
    if (byte === undefined) throw new Error('EBML truncated vint');
    value = value * 256 + byte;
  }
  const allOnes = keepMarker ? false : value === Math.pow(2, 7 * length) - 1;
  return { value: allOnes ? Infinity : value, length };
}

function parseEbmlElements(buffer, start, end, onElement) {
  let pos = start;
  while (pos + 2 <= end) {
    const id = readEbmlVint(buffer, pos, true);
    if (pos + id.length >= end) break;
    const size = readEbmlVint(buffer, pos + id.length);
    const bodyStart = pos + id.length + size.length;
    const bodyEnd = size.value === Infinity ? end : Math.min(end, bodyStart + size.value);
    if (bodyEnd > end || bodyEnd < bodyStart) break;
    onElement(id.value, bodyStart, bodyEnd);
    pos = bodyEnd;
  }
}

function extractWebmOpus(buffer) {
  const masters = new Set([0x18538067, 0x1549a966, 0x1654ae6b, 0xae, 0x1f43b675, 0xa0]);
  let timecodeScale = 1000000;
  let clusterTimecode = 0;
  let opusHead = null;
  let lacedBlocks = 0;
  const packets = [];

  const readUint = (start, end) => {
    let value = 0;
    for (let i = start; i < end; i += 1) value = value * 256 + buffer[i];
    return value;
  };

  const parseBlock = (start, end) => {
    let pos = start;
    const track = readEbmlVint(buffer, pos, true);
    pos += track.length;
    if (pos + 3 > end) return;
    const relative = buffer.readInt16BE(pos);
    pos += 2;
    const flags = buffer[pos];
    pos += 1;
    const lacing = (flags >> 1) & 0x3;
    const timeMs = ((clusterTimecode + relative) * timecodeScale) / 1e6;
    const granule = Math.max(0, Math.round(timeMs * 48));
    if (lacing !== 0) {
      lacedBlocks += 1;
      return;
    }
    const data = buffer.subarray(pos, end);
    if (data.length) packets.push({ data, granule });
  };

  const walk = (start, end) => {
    parseEbmlElements(buffer, start, end, (id, bodyStart, bodyEnd) => {
      if (id === 0x2ad7b1) timecodeScale = readUint(bodyStart, bodyEnd);
      else if (id === 0x63a2 && !opusHead) opusHead = buffer.subarray(bodyStart, bodyEnd);
      else if (id === 0xe7) clusterTimecode = readUint(bodyStart, bodyEnd);
      else if (id === 0xa3 || id === 0xa1) parseBlock(bodyStart, bodyEnd);
      else if (masters.has(id)) walk(bodyStart, bodyEnd);
    });
  };

  walk(0, buffer.length);
  if (!packets.length) throw new Error(`No WebM Opus packets extracted (lacedBlocks=${lacedBlocks})`);
  return { packets, opusHead, lacedBlocks, timecodeScale };
}

function makeOpusHead(channels, preSkip, sampleRate) {
  const head = Buffer.alloc(19);
  head.write('OpusHead', 0, 'latin1');
  head[8] = 1;
  head[9] = channels;
  head.writeUInt16LE(preSkip, 10);
  head.writeUInt32LE(sampleRate, 12);
  head.writeInt16LE(0, 16);
  head[18] = 0;
  return head;
}

function opusHeaderOf(opusHead) {
  if (opusHead && opusHead.length >= 19 && opusHead.subarray(0, 8).toString('latin1') === 'OpusHead') {
    return Buffer.from(opusHead.subarray(0, 19));
  }
  return makeOpusHead(2, 312, 48000);
}

function buildOgg(head, packets, vendorText = 'CYPHER MD') {
  const vendor = Buffer.from(vendorText, 'latin1');
  const tags = Buffer.alloc(8 + 4 + vendor.length + 4);
  tags.write('OpusTags', 0, 'latin1');
  tags.writeUInt32LE(vendor.length, 8);
  vendor.copy(tags, 12);
  tags.writeUInt32LE(0, 12 + vendor.length);

  const serial = Math.floor(Math.random() * 0xffffffff) >>> 0;
  let sequence = 0;

  const crc32 = (page) => {
    let crc = 0;
    for (const byte of page) {
      crc ^= byte << 24;
      for (let i = 0; i < 8; i += 1) {
        crc = crc & 0x80000000 ? ((crc << 1) ^ 0x04c11db7) >>> 0 : (crc << 1) >>> 0;
      }
    }
    return crc >>> 0;
  };

  const makePage = (packet, granule, headerType) => {
    const lacing = [];
    let remaining = packet.length;
    while (remaining >= 255) {
      lacing.push(255);
      remaining -= 255;
    }
    lacing.push(remaining);
    const page = Buffer.alloc(27 + lacing.length + packet.length);
    page.write('OggS', 0, 'latin1');
    page[4] = 0;
    page[5] = headerType;
    page.writeBigUInt64LE(BigInt(granule), 6);
    page.writeUInt32LE(serial, 14);
    page.writeUInt32LE(sequence, 18);
    page[26] = lacing.length;
    Buffer.from(lacing).copy(page, 27);
    packet.copy(page, 27 + lacing.length);
    page.writeUInt32LE(crc32(page), 22);
    sequence += 1;
    return page;
  };

  return {
    buffer: Buffer.concat([
      makePage(head, 0, 0x02),
      makePage(tags, 0, 0x00),
      ...packets.map((packet, index) => makePage(packet.data, packet.granule, index === packets.length - 1 ? 0x04 : 0x00))
    ]),
    packets: packets.length
  };
}

function webmOpusToOgg(buffer) {
  const { packets, opusHead, lacedBlocks } = extractWebmOpus(buffer);
  const head = opusHeaderOf(opusHead);
  const ogg = buildOgg(head, packets);
  return {
    ...ogg,
    lacedBlocks,
    channels: head[9],
    preSkip: head.readUInt16LE(10)
  };
}

async function decodeWebmOpusToMonoPcm(buffer) {
  const { packets, opusHead, lacedBlocks } = extractWebmOpus(buffer);
  const head = opusHeaderOf(opusHead);
  const { OpusDecoder } = require('opus-decoder');

  const decoder = new OpusDecoder({
    channels: head[9] || 2,
    preSkip: head.readUInt16LE(10),
    sampleRate: 48000
  });
  await decoder.ready;
  let decoded;
  try {
    decoded = decoder.decodeFrames(packets.map((packet) => new Uint8Array(packet.data)));
  } finally {
    decoder.free();
  }

  const channelData = decoded?.channelData || [];
  const samples = decoded?.samplesDecoded || 0;
  if (!samples || !channelData.length) throw new Error(`Opus decode produced no PCM (frames=${packets.length} samples=${samples} errors=${decoded?.errors?.length || 0})`);

  const left = channelData[0];
  const right = channelData[1] || left;
  const pcm = new Int16Array(samples);
  for (let i = 0; i < samples; i += 1) {
    const value = (left[i] + right[i]) / 2;
    pcm[i] = value < 0 ? Math.max(-32768, Math.round(value * 32768)) : Math.min(32767, Math.round(value * 32767));
  }

  return {
    pcm,
    frames: packets.length,
    samples,
    sourceChannels: channelData.length,
    sampleRate: decoded.sampleRate || 48000,
    preSkip: head.readUInt16LE(10),
    lacedBlocks,
    decodeErrors: decoded.errors?.length || 0
  };
}

function extractOggOpus(buffer) {
  if (!buffer || buffer.length < 27 || buffer.subarray(0, 4).toString('latin1') !== 'OggS') {
    throw new Error('Not an OGG stream');
  }
  const packets = [];
  let opusHead = null;
  let offset = 0;
  let pending = [];
  while (offset + 27 <= buffer.length) {
    if (buffer.subarray(offset, offset + 4).toString('latin1') !== 'OggS') break;
    const segments = buffer[offset + 26];
    const tableStart = offset + 27;
    const dataStart = tableStart + segments;
    if (dataStart > buffer.length) break;
    let dataLength = 0;
    for (let i = 0; i < segments; i += 1) dataLength += buffer[tableStart + i];
    if (dataStart + dataLength > buffer.length) break;

    let cursor = dataStart;
    let current = pending;
    for (let i = 0; i < segments; i += 1) {
      const lace = buffer[tableStart + i];
      current.push(buffer.subarray(cursor, cursor + lace));
      cursor += lace;
      if (lace < 255) {
        packets.push(Buffer.concat(current));
        current = [];
      }
    }
    pending = current;
    offset = dataStart + dataLength;
  }
  if (!packets.length) throw new Error('No OGG packets extracted');
  if (packets[0]?.subarray(0, 8).toString('latin1') === 'OpusHead') opusHead = packets.shift();
  if (packets[0]?.subarray(0, 8).toString('latin1') === 'OpusTags') packets.shift();
  if (!packets.length) throw new Error('No Opus audio packets in OGG');
  return { packets, opusHead };
}

async function decodeOggOpusToMonoPcm(buffer) {
  const { packets, opusHead } = extractOggOpus(buffer);
  const head = opusHeaderOf(opusHead);
  const { OpusDecoder } = require('opus-decoder');
  const preSkip = head.readUInt16LE(10);

  const decoder = new OpusDecoder({
    channels: head[9] || 1,
    preSkip,
    sampleRate: 48000
  });
  await decoder.ready;
  let decoded;
  try {
    decoded = decoder.decodeFrames(packets.map((packet) => new Uint8Array(packet)));
  } finally {
    decoder.free();
  }

  const channelData = decoded?.channelData || [];
  const samples = decoded?.samplesDecoded || 0;
  if (!samples || !channelData.length) throw new Error(`Opus decode produced no PCM (frames=${packets.length} samples=${samples} errors=${decoded?.errors?.length || 0})`);

  const left = channelData[0];
  const right = channelData[1] || left;
  const pcm = new Int16Array(samples);
  for (let i = 0; i < samples; i += 1) {
    const value = (left[i] + right[i]) / 2;
    pcm[i] = value < 0 ? Math.max(-32768, Math.round(value * 32768)) : Math.min(32767, Math.round(value * 32767));
  }

  return {
    pcm,
    frames: packets.length,
    samples,
    sourceChannels: channelData.length,
    sampleRate: decoded.sampleRate || 48000,
    preSkip,
    decodeErrors: decoded.errors?.length || 0
  };
}

function pcmToWaveform(pcm) {
  const buckets = 64;
  const values = [];
  for (let i = 0; i < buckets; i += 1) {
    const start = Math.floor((i * pcm.length) / buckets);
    const end = Math.max(start + 1, Math.floor(((i + 1) * pcm.length) / buckets));
    let sum = 0;
    for (let j = start; j < end; j += 1) sum += Math.abs(pcm[j] || 0) / 32768;
    values.push(sum / (end - start));
  }
  const peak = Math.max(...values);
  const multiplier = peak > 0 ? 1 / peak : 0;
  return Uint8Array.from(values.map((value) => Math.min(100, Math.floor(value * multiplier * 100))));
}

async function pcmToMp3(pcm, sampleRate) {
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const encoder = new Mp3Encoder(1, sampleRate, 128);
  const chunks = [];
  const blockSize = 1152;
  for (let i = 0; i < pcm.length; i += blockSize) {
    const encoded = encoder.encodeBuffer(pcm.subarray(i, i + blockSize));
    if (encoded.length) chunks.push(Buffer.from(encoded));
  }
  const flushed = encoder.flush();
  if (flushed.length) chunks.push(Buffer.from(flushed));
  if (!chunks.length) throw new Error(`MP3 encode produced no frames (samples=${pcm.length} sampleRate=${sampleRate})`);
  return { buffer: Buffer.concat(chunks), mimetype: 'audio/mpeg', channels: 1, sampleRate };
}

async function pcmToMonoOgg(pcm, sampleRate, suggestedPreSkip = 312) {
  const { createEncoder, Application, Signal } = await import('libopus-wasm');
  const encoder = await createEncoder({
    channels: 1,
    sampleRate,
    application: Application.Audio,
    signal: Signal.Music,
    bitrate: 64000,
    vbr: true
  });
  const frameSize = encoder.frameSize;
  const preSkip = encoder.getLookahead() || suggestedPreSkip;
  const packets = [];
  try {
    for (let offset = 0, index = 0; offset < pcm.length; offset += frameSize, index += 1) {
      let frame = pcm.subarray(offset, Math.min(offset + frameSize, pcm.length));
      if (frame.length < frameSize) {
        const padded = new Int16Array(frameSize);
        padded.set(frame);
        frame = padded;
      }
      const encoded = encoder.encode(frame);
      if (!encoded.length) throw new Error(`Opus encode produced empty packet ${index}`);
      packets.push({ data: Buffer.from(encoded), granule: (index + 1) * frameSize + preSkip });
    }
  } finally {
    encoder.free();
  }
  if (!packets.length) throw new Error(`Opus encode produced no packets (samples=${pcm.length} sampleRate=${sampleRate})`);
  const ogg = buildOgg(makeOpusHead(1, preSkip, sampleRate), packets);
  return { ...ogg, mimetype: 'audio/ogg; codecs=opus', frames: packets.length, channels: 1, sampleRate, preSkip };
}

async function webmOpusToMp3(buffer) {
  const decoded = await decodeWebmOpusToMonoPcm(buffer);
  const mp3 = await pcmToMp3(decoded.pcm, decoded.sampleRate);
  return { ...decoded, ...mp3 };
}

async function webmOpusToMonoOgg(buffer) {
  const decoded = await decodeWebmOpusToMonoPcm(buffer);
  const ogg = await pcmToMonoOgg(decoded.pcm, decoded.sampleRate, decoded.preSkip);
  return { ...decoded, ...ogg, waveform: pcmToWaveform(decoded.pcm) };
}

function normalizeMp4Brand(buffer) {
  const ftyp = buffer.subarray(0, 64).indexOf(Buffer.from('ftyp'));
  if (ftyp < 0 || ftyp + 8 > buffer.length) return { changed: false, reason: 'no-ftyp' };
  const offset = ftyp + 4;
  const brand = buffer.subarray(offset, offset + 4).toString('latin1');
  if (brand === 'M4A ' || brand === 'isom' || brand === 'mp42') return { changed: false, reason: `already-${brand.trim() || 'blank'}` };
  buffer.write('M4A ', offset, 4, 'latin1');
  return { changed: true, from: brand, to: 'M4A' };
}

async function downloadAudio(input, requested = 'mp3') {
  const id = getVideoId(input);
  const mode = ['mp3', 'ogg', 'mp4'].includes(requested) ? requested : 'mp3';
  const configuredMaxBytes = Number(process.env.YOUTUBE_MAX_BYTES);
  const maxBytes = Number.isFinite(configuredMaxBytes) && configuredMaxBytes > 0 ? configuredMaxBytes : 0;
  console.log(`[YOUTUBE] download requested mode=${mode} input=${id} maxBytes=${maxBytes || 'unlimited'}`);

  const downloadTask = async (info, client, potToken, sessionToken) => {
    const details = detailsOf(info);
    const formats = [...(info.streaming_data?.formats || []), ...(info.streaming_data?.adaptive_formats || [])];
    const usable = (format) => Boolean(format?.url || format?.signature_cipher || format?.cipher);
    const summarize = (format) => format ? {
      itag: format.itag,
      mimeType: format.mime_type,
      hasAudio: Boolean(format.has_audio),
      hasVideo: Boolean(format.has_video),
      hasUrl: Boolean(format.url),
      urlLength: format.url?.length || 0,
      hasSignatureCipher: Boolean(format.signature_cipher),
      signatureLength: format.signature_cipher?.length || 0,
      hasCipher: Boolean(format.cipher),
      cipherLength: format.cipher?.length || 0,
      contentLength: format.content_length || 0,
      bitrate: format.bitrate || 0
    } : null;
    const audioFormats = formats.filter((format) => format?.has_audio && usable(format));
    console.log(`[YOUTUBE] audioFormats client=${client} formats=${JSON.stringify(audioFormats.map(summarize))}`);

    const candidates = [];
    const opus = audioFormats.filter((format) => format.mime_type?.includes('webm') || [249, 250, 251].includes(format.itag)).sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
    const mp4 = audioFormats.find((format) => format.itag === 140);
    const muxed = audioFormats.find((format) => format.itag === 18);
    const fallback = audioFormats.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
    if (mode === 'ogg') {
      // The muxed itag 18 stream downloads reliably; opus/mp4 audio-only streams
      // frequently ECONNRESET and waste 30-60s. Try muxed first for speed.
      if (muxed) candidates.push({ itag: muxed.itag, mimetype: 'audio/mp4', label: 'muxed' });
      if (opus) candidates.push({ itag: opus.itag, mimetype: 'audio/ogg; codecs=opus', label: 'ogg-mono' });
      if (mp4) candidates.push({ itag: mp4.itag, mimetype: 'audio/mp4', label: 'mp4-fallback' });
      if (fallback && fallback !== opus && (fallback.mime_type?.includes('webm') || [249, 250, 251].includes(fallback.itag)) && !candidates.some((c) => c.itag === fallback.itag)) {
        candidates.push({ itag: fallback.itag, mimetype: 'audio/ogg; codecs=opus', label: 'ogg-fallback' });
      }
    } else if (mode === 'mp4') {
      if (muxed) candidates.push({ itag: muxed.itag, mimetype: 'audio/mp4', label: 'muxed' });
      if (mp4) candidates.push({ itag: mp4.itag, mimetype: 'audio/mp4', label: 'mp4' });
      if (fallback && !candidates.some((candidate) => candidate.itag === fallback.itag)) {
        candidates.push({ itag: fallback.itag, mimetype: 'audio/mp4', label: 'mp4-fallback' });
      }
    } else {
      // The muxed itag 18 stream has been the most reliably downloadable; try it
      // first so we don't sit through 60s ECONNRESET waits on audio-only formats.
      if (muxed) candidates.push({ itag: muxed.itag, mimetype: 'audio/mp4', label: 'muxed' });
      if (mp4) candidates.push({ itag: mp4.itag, mimetype: 'audio/mp4', label: 'mp4' });
      if (opus) candidates.push({ itag: opus.itag, mimetype: 'audio/mpeg', label: 'mp3-mono' });
      if (opus) candidates.push({ itag: opus.itag, mimetype: 'audio/ogg; codecs=opus', label: 'ogg-mono' });
      if (fallback && !candidates.some((candidate) => candidate.itag === fallback.itag)) {
        const webm = fallback.mime_type?.includes('webm') || [249, 250, 251].includes(fallback.itag);
        candidates.push({ itag: fallback.itag, mimetype: webm ? 'audio/mpeg' : 'audio/mp4', label: webm ? 'mp3-fallback' : 'fallback' });
      }
    }
    console.log(`[YOUTUBE] candidates client=${client} mode=${mode} list=${JSON.stringify(candidates)}`);

    const describeFormatUrl = (format) => {
      const raw = format?.url || format?.signature_cipher || format?.cipher || '';
      const params = new URLSearchParams(raw);
      let host = 'none';
      try {
        host = new URL(params.get('url') || raw).host;
      } catch (_) {}
      return {
        host,
        hasUrlParam: params.has('url'),
        urlLength: params.get('url')?.length || 0,
        hasPot: params.has('pot'),
        potLength: params.get('pot')?.length || 0,
        hasN: params.has('n'),
        nLength: params.get('n')?.length || 0,
        hasS: params.has('s'),
        sLength: params.get('s')?.length || 0,
        hasSabr: params.has('sabr'),
        hasCpn: params.has('cpn')
      };
    };
    const probeFormat = formats.find((format) => format.itag === candidates[0]?.itag);
    console.log(`[YOUTUBE] format client=${client} urlShape=${JSON.stringify(describeFormatUrl(probeFormat))} potForStream=${potToken?.length || 0}`);

    let lastError;
    for (const candidate of candidates) {
      try {
        const stream = await info.download({ itag: candidate.itag, type: 'audio' });
        let buffer = await streamToBuffer(stream, maxBytes);
        let mimetype = candidate.mimetype;
        let waveform;
        let transform = 'none';
        if (candidate.mimetype === 'audio/mpeg') {
          const mp3 = await webmOpusToMp3(buffer);
          buffer = mp3.buffer;
          waveform = mp3.waveform;
          transform = `webm-to-mono-mp3 frames=${mp3.frames} samples=${mp3.samples} channels=${mp3.channels} sampleRate=${mp3.sampleRate} laced=${mp3.lacedBlocks} decodeErrors=${mp3.decodeErrors}`;
        } else if (candidate.mimetype === 'audio/ogg; codecs=opus') {
          const ogg = mode === 'ogg' ? await webmOpusToMonoOgg(buffer) : webmOpusToOgg(buffer);
          buffer = ogg.buffer;
          waveform = ogg.waveform;
          transform = `webm-to-mono-ogg packets=${ogg.packets} frames=${ogg.frames || 'n/a'} laced=${ogg.lacedBlocks} channels=${ogg.channels} preSkip=${ogg.preSkip} decodeErrors=${ogg.decodeErrors || 0}`;
        } else if (candidate.mimetype === 'audio/mp4') {
          const brand = normalizeMp4Brand(buffer);
          transform = `mp4-brand changed=${brand.changed} ${brand.from || ''}->${brand.to || brand.reason || ''}`.trim();
        }
        const head = buffer.subarray(0, 32);
        console.log(`[YOUTUBE] buffer client=${client} mode=${mode} itag=${candidate.itag} label=${candidate.label} bytes=${buffer.length} headHex=${head.toString('hex')} headAscii=${head.toString('latin1').replace(/[^\x20-\x7e]/g, '.')} ftypOffset=${buffer.indexOf(Buffer.from('ftyp'))} moovOffset=${buffer.indexOf(Buffer.from('moov'))} mdatOffset=${buffer.indexOf(Buffer.from('mdat'))}`);
        console.log(`[YOUTUBE] transform client=${client} mode=${mode} itag=${candidate.itag} label=${candidate.label} ${transform}`);
        return { buffer, mimetype, waveform, details, seconds: details.seconds };
      } catch (err) {
        lastError = err;
        console.warn(`[YOUTUBE] download client=${client} itag=${candidate.itag} label=${candidate.label} failed reason=${describeError(err)}`);
      }
    }
    throw lastError || new Error('No downloadable audio format');
  };

  const configuredAttempts = Number(process.env.YOUTUBE_DOWNLOAD_ATTEMPTS);
  // Transient YouTube 302/403/ECONNRESET self-heal: retry with a fresh getInfo URL
  // and freshly minted PO token. This retry is what makes .play succeed reliably.
  const maxAttempts = Number.isFinite(configuredAttempts) && configuredAttempts > 0 ? Math.min(configuredAttempts, 5) : 2;
  let attemptError;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await withStreamingInfo(id, downloadTask);
    } catch (err) {
      attemptError = err;
      const message = err?.message || String(err);
      const transient = /HTTP (?:302|403|408|429|5\d\d)|ECONNRESET|ETIMEDOUT|socket hang up|fetch failed|terminated/i.test(message);
      if (!transient || attempt === maxAttempts) break;
      console.warn(`[YOUTUBE] retry attempt=${attempt + 1}/${maxAttempts} id=${id} reason=${describeError(err)}`);
      await new Promise((resolve) => setTimeout(resolve, 750 * attempt));
    }
  }
  throw attemptError;
}

async function status() {
  const po = await ensurePoToken(await getYouTube());
  return {
    source: po?.source || 'none',
    error: po ? lastPoError : lastPoError || 'auto PO token disabled'
  };
}

module.exports = {
  getVideoId,
  getVideoMeta,
  searchSong,
  searchSongs,
  downloadAudio,
  ensurePoToken,
  status,
  getSessionInfo,
  getPoChallenge,
  exchangePoIntegrity,
  setWebViewPoToken,
  getPendingWebViewMints,
  decodeOggOpusToMonoPcm,
  decodeWebmOpusToMonoPcm,
  pcmToMonoOgg,
  pcmToMp3,
  pcmToWaveform
};
