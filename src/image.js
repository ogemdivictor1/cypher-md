'use strict';

let sharp = null;
if (process.env.CYPHER_IMAGE_FORCE_WASM !== '1') {
  try {
    sharp = require('sharp');
  } catch (err) {
    console.warn('[IMG] sharp native module unavailable:', err.message);
  }
}

let wasmPromise = null;

function loadWasm() {
  if (!wasmPromise) {
    wasmPromise = import('./image-wasm.mjs')
      .then((mod) => {
        console.log('[IMG] WASM image engine loaded');
        return mod;
      })
      .catch((err) => {
        console.warn('[IMG] WASM image engine unavailable:', err.message);
        return null;
      });
  }
  return wasmPromise;
}

async function toWebp(buffer, options = {}) {
  if (sharp) return sharp(buffer).webp(options).toBuffer();
  const mod = await loadWasm();
  if (!mod) throw new Error('❌ Image processing is unavailable on this build.');
  return mod.toWebp(buffer, options);
}

async function toPng(buffer) {
  if (sharp) return sharp(buffer).png().toBuffer();
  const mod = await loadWasm();
  if (!mod) throw new Error('❌ Image processing is unavailable on this build.');
  return mod.toPng(buffer);
}

async function toJpeg(buffer, options = {}) {
  if (sharp) return sharp(buffer).jpeg(options).toBuffer();
  const mod = await loadWasm();
  if (!mod) throw new Error('❌ Image processing is unavailable on this build.');
  return mod.toJpeg(buffer, options);
}

async function svgToPng(svg) {
  if (!sharp) throw new Error('Image rendering is unavailable on this build.');
  return sharp(Buffer.from(svg)).png().toBuffer();
}

module.exports = { hasSharp: !!sharp, toWebp, toPng, toJpeg, svgToPng };
