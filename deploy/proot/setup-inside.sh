#!/usr/bin/env bash
# Runs INSIDE the proot rootfs. Installs runtime deps, Node, and bot node_modules.
# Usage: /bin/bash /opt/cypher-setup/setup-inside.sh <armhf|arm64>
set -euo pipefail

ARCH="${1:-}"
# shellcheck source=/dev/null
. /opt/cypher-setup/versions.env
require_arch "$ARCH"

NODE_ARCH="$(arch_node "$ARCH")"

echo "[setup] arch=$ARCH nodeArch=$NODE_ARCH node=$NODE_VERSION debian=$DEBIAN_SUITE"

# Point apt at a faster mirror if configured (set DEBIAN_MIRROR="deb.debian.org" to opt out)
if [ -n "${DEBIAN_MIRROR:-}" ]; then
  for f in /etc/apt/sources.list /etc/apt/sources.list.d/*.sources /etc/apt/sources.list.d/*.list; do
    [ -f "$f" ] && sed -i "s|deb.debian.org|${DEBIAN_MIRROR}|g" "$f"
  done
fi

export DEBIAN_FRONTEND=noninteractive
APT_OPTS="-o Acquire::Retries=5 -o Acquire::ForceIPv4=true -o Acquire::http::Timeout=30"
apt-get $APT_OPTS update
# NOTE: no system libvips — sharp 0.34 bundles libvips via @img/sharp-libvips-linux-*
apt-get $APT_OPTS install -y --no-install-recommends --fix-missing \
  ca-certificates curl xz-utils \
  ffmpeg python3
rm -rf /var/lib/apt/lists/*

NODE_DIST="node-v${NODE_VERSION}-linux-${NODE_ARCH}"
NODE_URL="${NODE_BASE_URL:-https://nodejs.org/dist}/v${NODE_VERSION}/${NODE_DIST}.tar.xz"
echo "[setup] Installing Node: $NODE_URL"
curl -fL --retry 3 "$NODE_URL" | tar -xJ -C /usr/local --strip-components=1

node -v
npm -v

echo "[setup] Installing bot dependencies in $APP_DIR"
cd "$APP_DIR"

# scripts/download-warp.js has no skip switch and would fetch x86/arm64 WARP binaries
# (wrong arch on armhf), so run npm with --ignore-scripts. sharp 0.34 needs no
# install script: its binaries come from optionalDependencies (@img/sharp-*).
npm ci --omit=dev --no-audit --no-fund --ignore-scripts

# Hard gate: sharp must load its bundled libvips for this arch.
node -e "const s=require('sharp'); console.log('[setup] sharp', s.versions.sharp, '| libvips', s.versions.vips)"

# Clean caches to shrink the artifact
npm cache clean --force 2>/dev/null || true
rm -rf /root/.npm /tmp/* /var/tmp/*

# Install the stable entrypoint
install -m 0755 /opt/cypher-setup/entrypoint.sh "$APP_DIR/start-cypher.sh"

echo "[setup] done"
