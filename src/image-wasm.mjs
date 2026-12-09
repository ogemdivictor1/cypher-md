import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

let readyPromise = null;
let api = null;

function wasmPath(spec) {
  return require.resolve(spec);
}

function sniff(buffer) {
  const b = buffer;
  if (!b || b.length < 4) return 'unknown';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (
    b.length >= 12 &&
    b.toString('ascii', 0, 4) === 'RIFF' &&
    b.toString('ascii', 8, 12) === 'WEBP'
  ) return 'webp';
  if (b.length >= 3 && b.toString('ascii', 0, 3) === 'GIF') return 'gif';
  return 'unknown';
}

async function compile(spec) {
  const bytes = fs.readFileSync(wasmPath(spec));
  return WebAssembly.compile(bytes);
}

function toBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  if (ArrayBuffer.isView(value)) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }
  return Buffer.from(value);
}

async function init() {
  if (api) return api;
  if (readyPromise) return readyPromise;
  readyPromise = (async () => {
    const [feature, webpEnc, webpDec, jpegEnc, jpegDec, pngEnc, pngDec] =
      await Promise.all([
        import('wasm-feature-detect'),
        import('@jsquash/webp/encode.js'),
        import('@jsquash/webp/decode.js'),
        import('@jsquash/jpeg/encode.js'),
        import('@jsquash/jpeg/decode.js'),
        import('@jsquash/png/encode.js'),
        import('@jsquash/png/decode.js'),
      ]);

    const useSimd = await feature.simd();
    const [webpEncWasm, webpDecWasm, jpegEncWasm, jpegDecWasm, pngWasm] =
      await Promise.all([
        compile(
          useSimd
            ? '@jsquash/webp/codec/enc/webp_enc_simd.wasm'
            : '@jsquash/webp/codec/enc/webp_enc.wasm'
        ),
        compile('@jsquash/webp/codec/dec/webp_dec.wasm'),
        compile('@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm'),
        compile('@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm'),
        compile('@jsquash/png/codec/pkg/squoosh_png_bg.wasm'),
      ]);

    await Promise.all([
      webpEnc.init(webpEncWasm),
      webpDec.init(webpDecWasm),
      jpegEnc.init(jpegEncWasm),
      jpegDec.init(jpegDecWasm),
      pngEnc.init(pngWasm),
      pngDec.init(pngWasm),
    ]);

    api = {
      webpEncode: webpEnc.default,
      webpDecode: webpDec.default,
      jpegEncode: jpegEnc.default,
      jpegDecode: jpegDec.default,
      pngEncode: pngEnc.default,
      pngDecode: pngDec.default,
    };
    return api;
  })();
  return readyPromise;
}

export async function decode(buffer) {
  const a = await init();
  const kind = sniff(buffer);
  if (kind === 'jpeg') return a.jpegDecode(buffer);
  if (kind === 'png') return a.pngDecode(buffer);
  if (kind === 'webp') return a.webpDecode(buffer);
  if (kind === 'gif') throw new Error('GIF input is not supported by the WASM image engine');
  try {
    return await a.jpegDecode(buffer);
  } catch (_) {}
  return a.pngDecode(buffer);
}

export async function toWebp(buffer, options = {}) {
  const a = await init();
  if (sniff(buffer) === 'webp') return toBuffer(buffer);
  const image = await decode(buffer);
  const out = await a.webpEncode(
    { data: image.data, width: image.width, height: image.height },
    { quality: 80, ...options }
  );
  return toBuffer(out);
}

export async function toPng(buffer) {
  const a = await init();
  if (sniff(buffer) === 'png') return toBuffer(buffer);
  const image = await decode(buffer);
  const out = await a.pngEncode({
    data: image.data,
    width: image.width,
    height: image.height,
  });
  return toBuffer(out);
}

export async function toJpeg(buffer, options = {}) {
  const a = await init();
  if (sniff(buffer) === 'jpeg' && !Object.keys(options).length) return toBuffer(buffer);
  const image = await decode(buffer);
  const out = await a.jpegEncode(
    { data: image.data, width: image.width, height: image.height },
    { quality: 90, ...options }
  );
  return toBuffer(out);
}
