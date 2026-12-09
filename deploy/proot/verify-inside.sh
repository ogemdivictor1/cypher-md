#!/usr/bin/env bash
# Runs INSIDE the proot rootfs to validate the runtime for a given arch.
# Usage: /bin/bash /opt/cypher-setup/verify-inside.sh <armhf|arm64>
set -euo pipefail

ARCH="${1:-}"
. /opt/cypher-setup/versions.env
require_arch "$ARCH"

cd "${APP_DIR:-/opt/cypher-md}"
FAIL=0
pass() { echo "PASS: $*"; }
fail() { echo "FAIL: $*"; FAIL=1; }

echo "== verify: arch=$ARCH =="

# Node
if node -v | grep -q "v${NODE_VERSION}"; then pass "node version $(node -v)"; else fail "node version expected v${NODE_VERSION} got $(node -v 2>&1 || echo none)"; fi

# npm
if npm -v >/dev/null 2>&1; then pass "npm $(npm -v)"; else fail "npm missing"; fi

# ffmpeg
if ffmpeg -version >/dev/null 2>&1; then pass "ffmpeg present"; else fail "ffmpeg missing/broken"; fi

# python3
if python3 --version >/dev/null 2>&1; then pass "python3 $(python3 --version 2>&1)"; else fail "python3 missing"; fi

# whatsapp-rust-bridge (WASM, arch-independent, ESM-only)
if node -e "import('whatsapp-rust-bridge').then(m=>{if(!m.LTHashAntiTampering) throw new Error('missing exports'); console.log('ok')})" >/dev/null 2>&1; then
  pass "whatsapp-rust-bridge (wasm) loads"
else
  fail "whatsapp-rust-bridge failed to load"
fi

# sharp: version + real encode (exercises bundled libvips for this arch)
node -e "const s=require('sharp'); console.log('sharp', s.versions.sharp, '| libvips', s.versions.vips, '| platform', process.platform+'-'+process.arch)"
if node <<'NODE'
const sharp = require('sharp');
(async () => {
  const buf = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 255, g: 0, b: 0 } } })
    .webp().toBuffer();
  if (!buf || buf.length < 20) throw new Error('empty webp');
  const meta = await sharp(buf).metadata();
  if (meta.format !== 'webp') throw new Error('format=' + meta.format);
  console.log('sharp ok', meta.format, buf.length);
})().catch(e => { console.error(e); process.exit(1); });
NODE
then pass "sharp webp encode"; else fail "sharp webp encode"; fi

echo "== verify: $([ $FAIL -eq 0 ] && echo PASS || echo FAIL) =="
exit $FAIL
