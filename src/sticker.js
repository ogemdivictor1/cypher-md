'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const BRIDGE_HOST = '127.0.0.1';
const BRIDGE_PORT = Number(process.env.CYPHER_MEDIA_BRIDGE_PORT || 10081);
const STICKER_SIZE = 512;
const DEFAULT_MAX_MS = 15000;
const DEFAULT_FPS = 6;
const MAX_WEBP_BYTES = 900 * 1024;
const TARGET_OPUS_RATE = 48000;

function isAvailable() {
  return process.env.CYPHER_ANDROID === '1';
}

function callBridge(payload, timeoutMs = 90000) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: BRIDGE_HOST, port: BRIDGE_PORT });
    let buffer = '';
    let settled = false;
    const timer = setTimeout(() => finish(new Error('media bridge timed out')), timeoutMs);

    function finish(err, value) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { socket.destroy(); } catch (_) {}
      if (err) reject(err); else resolve(value);
    }

    socket.setEncoding('utf8');
    socket.on('connect', () => {
      socket.write(JSON.stringify(payload) + '\n');
    });
    socket.on('data', (chunk) => {
      buffer += chunk;
      const nl = buffer.indexOf('\n');
      if (nl === -1) return;
      const line = buffer.slice(0, nl);
      try {
        const res = JSON.parse(line);
        if (res && res.ok === false) {
          finish(new Error('media bridge error: ' + (res.error || 'unknown')));
        } else {
          finish(null, res);
        }
      } catch (err) {
        finish(new Error('media bridge bad response: ' + err.message));
      }
    });
    socket.on('error', (err) => finish(new Error('media bridge connect failed: ' + err.message)));
    socket.on('close', () => finish(new Error('media bridge closed before response')));
  });
}

function readChunks(webp) {
  if (
    webp.length < 12 ||
    webp.toString('latin1', 0, 4) !== 'RIFF' ||
    webp.toString('latin1', 8, 12) !== 'WEBP'
  ) {
    throw new Error('not a WebP still image');
  }
  const chunks = [];
  let offset = 12;
  while (offset + 8 <= webp.length) {
    const fourcc = webp.toString('latin1', offset, offset + 4);
    const size = webp.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + size;
    if (end > webp.length) break;
    chunks.push({ fourcc, data: webp.subarray(start, end) });
    offset = end + (size & 1);
  }
  return chunks;
}

function encodeChunk(fourcc, payload) {
  const pad = payload.length & 1;
  const out = Buffer.allocUnsafe(8 + payload.length + pad);
  out.write(fourcc, 0, 'latin1');
  out.writeUInt32LE(payload.length, 4);
  payload.copy(out, 8);
  if (pad) out[out.length - 1] = 0;
  return out;
}

function writeUInt24LE(buf, offset, value) {
  buf[offset] = value & 0xff;
  buf[offset + 1] = (value >> 8) & 0xff;
  buf[offset + 2] = (value >> 16) & 0xff;
}

function readUInt24LE(buf, offset) {
  return buf[offset] | (buf[offset + 1] << 8) | (buf[offset + 2] << 16);
}

function stickerPackId(packName = '', publisher = '') {
  const hash = crypto
    .createHash('sha256')
    .update(`cypher-md|${packName}|${publisher}`)
    .digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`;
}

function buildStickerMeta({ packName = 'CYPHER-MD', publisher = 'CYPHER-MD', emojis = ['🔊'], soundSha256 = null } = {}) {
  const emojiList = Array.isArray(emojis)
    ? emojis.map((e) => String(e).trim()).filter(Boolean)
    : String(emojis || '').trim()
      ? [String(emojis).trim()]
      : ['🔊'];
  const meta = { 'sticker-pack-id': stickerPackId(packName, publisher) };
  if (packName) meta['sticker-pack-name'] = packName;
  if (publisher) meta['sticker-pack-publisher'] = publisher;
  meta.emojis = emojiList.length ? emojiList : ['🔊'];
  if (soundSha256) meta['sound-sha256'] = soundSha256;
  return meta;
}

function buildWhatsAppExif(meta) {
  const jsonBytes = Buffer.from(JSON.stringify(meta), 'utf8');
  const header = Buffer.alloc(26);
  header[0] = 0x4d;
  header[1] = 0x4d;
  header[2] = 0x00;
  header[3] = 0x2a;
  header.writeUInt32BE(8, 4);
  header.writeUInt16BE(1, 8);
  header.writeUInt16BE(0x5741, 10);
  header.writeUInt16BE(7, 12);
  header.writeUInt32BE(jsonBytes.length, 14);
  header.writeUInt32BE(26, 18);
  header.writeUInt32BE(0, 22);
  return Buffer.concat([header, jsonBytes]);
}

function inferWebpDimensions(chunks) {
  const vp8x = chunks.find((c) => c.fourcc === 'VP8X');
  if (vp8x && vp8x.data.length >= 10) {
    return { width: readUInt24LE(vp8x.data, 4) + 1, height: readUInt24LE(vp8x.data, 7) + 1 };
  }
  const vp8l = chunks.find((c) => c.fourcc === 'VP8L');
  if (vp8l && vp8l.data.length >= 5 && vp8l.data[0] === 0x2f) {
    const bits = vp8l.data.readUInt32LE(1);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  return { width: STICKER_SIZE, height: STICKER_SIZE };
}

function injectWhatsAppExif(webp, meta) {
  const chunks = readChunks(webp);
  const exif = encodeChunk('EXIF', buildWhatsAppExif(meta));
  const { width, height } = inferWebpDimensions(chunks);
  const vp8xChunk = chunks.find((c) => c.fourcc === 'VP8X');
  const hasAlpha = Boolean(
    (vp8xChunk && (vp8xChunk.data[0] & 0x10)) ||
      chunks.some((c) => c.fourcc === 'ALPH' || c.fourcc === 'VP8L')
  );
  const hasAnim = chunks.some((c) => c.fourcc === 'ANIM') && chunks.some((c) => c.fourcc === 'ANMF');

  let outChunks;
  if (hasAnim) {
    const filtered = chunks.filter((c) => c.fourcc !== 'EXIF' && c.fourcc !== 'VP8X');
    const vp8x = Buffer.alloc(10);
    const oldFlags = vp8xChunk ? vp8xChunk.data[0] : 0;
    vp8x[0] = oldFlags | 0x02 | 0x08 | (hasAlpha ? 0x10 : 0);
    writeUInt24LE(vp8x, 4, width - 1);
    writeUInt24LE(vp8x, 7, height - 1);
    outChunks = [encodeChunk('VP8X', vp8x), ...filtered.map((c) => encodeChunk(c.fourcc, c.data)), exif];
  } else {
    const frameChunks = chunks.filter((c) => c.fourcc === 'ALPH' || c.fourcc === 'VP8 ' || c.fourcc === 'VP8L');
    const framePayload = Buffer.concat(frameChunks.map((c) => encodeChunk(c.fourcc, c.data)));
    const vp8x = Buffer.alloc(10);
    vp8x[0] = 0x08 | (hasAlpha ? 0x10 : 0);
    writeUInt24LE(vp8x, 4, width - 1);
    writeUInt24LE(vp8x, 7, height - 1);
    outChunks = [encodeChunk('VP8X', vp8x), framePayload, exif];
  }

  const body = Buffer.concat(outChunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(body.length + 4, 4);
  header.write('WEBP', 8, 'latin1');
  return Buffer.concat([header, body]);
}

function frameImageData(still) {
  const chunks = readChunks(still);
  const alpha = chunks.some((c) => c.fourcc === 'ALPH');
  const parts = chunks
    .filter((c) => c.fourcc === 'ALPH' || c.fourcc === 'VP8 ' || c.fourcc === 'VP8L')
    .map((c) => encodeChunk(c.fourcc, c.data));
  if (!parts.length) throw new Error('WebP still has no image bitstream');
  return { data: Buffer.concat(parts), alpha };
}

function assembleAnimatedWebp(stills, durationMs, size) {
  if (!stills.length) throw new Error('no still frames to assemble');
  const frames = stills.map(frameImageData);
  const hasAlpha = frames.some((f) => f.alpha);

  const vp8x = Buffer.alloc(10);
  vp8x.writeUInt8(0x02 | (hasAlpha ? 0x10 : 0x00), 0);
  vp8x.writeUIntLE(size - 1, 4, 3);
  vp8x.writeUIntLE(size - 1, 7, 3);

  const anim = Buffer.alloc(6);
  anim.writeUInt32LE(0x00000000, 0);
  anim.writeUInt16LE(0, 4);

  const parts = [encodeChunk('VP8X', vp8x), encodeChunk('ANIM', anim)];
  const dur = Math.max(1, Math.min(0xffffff, Math.round(durationMs)));

  frames.forEach((frame) => {
    const header = Buffer.alloc(16);
    header.writeUIntLE(0, 0, 3);
    header.writeUIntLE(0, 3, 3);
    header.writeUIntLE(size - 1, 6, 3);
    header.writeUIntLE(size - 1, 9, 3);
    header.writeUIntLE(dur, 12, 3);
    header.writeUInt8(0, 15);
    parts.push(encodeChunk('ANMF', Buffer.concat([header, frame.data])));
  });

  const body = Buffer.concat(parts);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(body.length + 4, 4);
  header.write('WEBP', 8, 'latin1');
  return Buffer.concat([header, body]);
}

async function framesToAnimatedWebp(framePaths, frameMs) {
  const image = require('./image');
  let paths = framePaths.slice();
  let durationMs = frameMs;
  let quality = 60;
  let webp = null;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const stills = [];
    for (const file of paths) {
      const jpeg = fs.readFileSync(file);
      stills.push(await image.toWebp(jpeg, { quality }));
    }
    webp = assembleAnimatedWebp(stills, durationMs, STICKER_SIZE);
    console.log(
      `[STICKER] assembled frames=${paths.length} ms=${durationMs} quality=${quality} bytes=${webp.length}`
    );
    if (webp.length <= MAX_WEBP_BYTES) break;
    if (paths.length > 16) {
      paths = paths.filter((_, index) => index % 2 === 0);
      durationMs *= 2;
    } else {
      quality = Math.max(25, quality - 12);
    }
  }
  if (webp.length > MAX_WEBP_BYTES) {
    console.warn(`[STICKER] animated webp still large: ${webp.length} bytes`);
  }
  return webp;
}

function parseWav(buffer) {
  if (
    buffer.length < 12 ||
    buffer.toString('latin1', 0, 4) !== 'RIFF' ||
    buffer.toString('latin1', 8, 12) !== 'WAVE'
  ) {
    throw new Error('not a WAV file');
  }
  let fmt = null;
  let pcm = null;
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('latin1', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (id === 'fmt ' && size >= 16) {
      fmt = {
        audioFormat: buffer.readUInt16LE(start),
        channels: buffer.readUInt16LE(start + 2),
        sampleRate: buffer.readUInt32LE(start + 4),
        bits: buffer.readUInt16LE(start + 14)
      };
    } else if (id === 'data') {
      pcm = buffer.subarray(start, start + size);
    }
    offset = start + size + (size & 1);
  }
  if (!fmt || !pcm) throw new Error('WAV missing fmt/data chunk');
  if (fmt.audioFormat !== 1 || fmt.bits !== 16) {
    throw new Error(`unsupported WAV format=${fmt.audioFormat} bits=${fmt.bits}`);
  }
  const samples = Math.floor(pcm.length / 2);
  const out = new Int16Array(samples);
  for (let i = 0; i < samples; i += 1) out[i] = pcm.readInt16LE(i * 2);
  return { pcm: out, sampleRate: fmt.sampleRate, channels: Math.max(1, fmt.channels) };
}

function toMono48k(pcm, sampleRate, channels) {
  const frames = Math.floor(pcm.length / channels);
  if (frames <= 0) return new Int16Array(0);
  const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i += 1) {
    let sum = 0;
    for (let c = 0; c < channels; c += 1) sum += pcm[i * channels + c];
    mono[i] = sum / channels;
  }
  if (sampleRate === TARGET_OPUS_RATE) {
    const out = new Int16Array(frames);
    for (let i = 0; i < frames; i += 1) out[i] = clamp16(mono[i]);
    return out;
  }
  const ratio = TARGET_OPUS_RATE / sampleRate;
  const length = Math.max(1, Math.floor(frames * ratio));
  const out = new Int16Array(length);
  for (let i = 0; i < length; i += 1) {
    const src = i / ratio;
    const idx = Math.floor(src);
    const frac = src - idx;
    const a = mono[Math.min(idx, frames - 1)];
    const b = mono[Math.min(idx + 1, frames - 1)];
    out[i] = clamp16(a + (b - a) * frac);
  }
  return out;
}

function clamp16(value) {
  if (value > 32767) return 32767;
  if (value < -32768) return -32768;
  return Math.round(value);
}

async function pcmToOpus(mono48k) {
  const youtube = require('./youtube');
  const ogg = await youtube.pcmToMonoOgg(mono48k, TARGET_OPUS_RATE);
  return {
    buffer: ogg.buffer,
    seconds: mono48k.length / TARGET_OPUS_RATE,
    frames: ogg.frames,
    sampleRate: TARGET_OPUS_RATE
  };
}

function cleanup(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
}

async function videoBufferToSticker(videoBuffer, options = {}) {
  if (!isAvailable()) {
    throw new Error('video stickers need the Android media bridge (native video decoder)');
  }
  const maxMs = options.maxMs || DEFAULT_MAX_MS;
  const fps = options.fps || DEFAULT_FPS;
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cypher-sticker-'));
  try {
    const videoPath = path.join(workDir, 'input_video');
    fs.writeFileSync(videoPath, videoBuffer);
    console.log(`[STICKER] bridge request bytes=${videoBuffer.length} fps=${fps} maxMs=${maxMs}`);
    const res = await callBridge({
      action: 'videoToSticker',
      video: videoPath,
      outDir: workDir,
      maxMs,
      fps,
      size: STICKER_SIZE
    });
    console.log(
      `[STICKER] bridge ok frames=${res.frameCount} frameMs=${res.frameMs} ` +
        `audio=${res.audioWav ? 'yes' : 'no'} durationMs=${res.durationMs}`
    );
    if (!Array.isArray(res.framePaths) || res.framePaths.length === 0) {
      throw new Error('media bridge returned no frames');
    }
    let webp = await framesToAnimatedWebp(res.framePaths, res.frameMs || 100);

    let audio = null;
    if (res.audioWav && fs.existsSync(res.audioWav)) {
      try {
        const wav = fs.readFileSync(res.audioWav);
        const parsed = parseWav(wav);
        const mono48k = toMono48k(parsed.pcm, parsed.sampleRate, parsed.channels);
        const maxSamples = Math.max(
          0,
          Math.round(((res.durationMs || maxMs) / 1000) * TARGET_OPUS_RATE)
        );
        const trimmed = maxSamples > 0 && mono48k.length > maxSamples ? mono48k.subarray(0, maxSamples) : mono48k;
        if (trimmed.length !== mono48k.length) {
          console.log(
            `[STICKER] audio trimmed wavSamples=${mono48k.length} -> ${trimmed.length} (durationMs=${res.durationMs})`
          );
        }
        if (trimmed.length > 0) {
          let _rms = 0;
          let _n = 0;
          for (let _i = 0; _i < trimmed.length; _i += 37) { _rms += trimmed[_i] * trimmed[_i]; _n += 1; }
          _rms = Math.sqrt(_rms / Math.max(1, _n));
          let _peak = 0;
          for (let _i = 0; _i < trimmed.length; _i += 37) { const _a = Math.abs(trimmed[_i]); if (_a > _peak) _peak = _a; }
          console.log(`[STICKER] audio pcm rms=${_rms.toFixed(1)} peak=${_peak} samples=${trimmed.length} rate=${parsed.sampleRate}`);
          audio = await pcmToOpus(trimmed);
          console.log(
            `[STICKER] opus bytes=${audio.buffer.length} seconds=${audio.seconds.toFixed(2)}`
          );
          try {
            const _fs = require('fs');
            const _dir = (process.env.CYPHER_DATA_DIR || 'files/data').replace(/[\\/]+$/, '');
            _fs.writeFileSync(_dir + '/snd_last.ogg', audio.buffer);
            console.log('[STICKER] saved ' + _dir + '/snd_last.ogg');
          } catch (_e) { console.log('[STICKER] save ogg failed: ' + (_e?.message || _e)); }
        }
      } catch (err) {
        console.warn('[STICKER] audio conversion failed:', err.message);
      }
    }

    if (audio?.buffer?.length) {
      try {
        const soundSha = crypto.createHash('sha256').update(audio.buffer).digest('base64');
        const meta = {
          'sticker-pack-id': stickerPackId('CYPHER-MD', ''),
          'sticker-pack-name': 'CYPHER-MD',
          'sticker-pack-publisher': '',
          'is-from-sticker-maker': 1,
          'sticker-maker-source-type': 4,
          'is-from-user-created-pack': 1,
          'sound-sha256': soundSha
        };
        webp = injectWhatsAppExif(webp, meta);
        console.log(`[STICKER] exif sound-sha256 schema injected sha=${soundSha.length} webp=${webp.length} bytes`);
      } catch (err) {
        console.warn('[STICKER] exif inject failed:', err.message);
      }
    }

    return { webp, audio };
  } finally {
    cleanup(workDir);
  }
}

module.exports = {
  isAvailable,
  videoBufferToSticker,
  assembleAnimatedWebp,
  injectWhatsAppExif,
  buildStickerMeta,
  parseWav,
  toMono48k,
  pcmToOpus,
  STICKER_SIZE,
  MAX_WEBP_BYTES
};
